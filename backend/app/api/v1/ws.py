"""Live session WebSocket endpoint.

Protocol
--------
The client opens the socket and must send an `auth` event first. Anything else
before authentication closes the connection. On success the server replies
`ready`, after which the connection is joined to its session room, or with no
session_id to the user's own channel.

Joining a session needs a seat in it: the lecturer who runs it, an admin, or
a student enrolled on its course, while it is prepared or active, and terms
consent, as every REST route asks. This is the socket behind the Teams
in-meeting panel as much as the web one. What the student has consented to be
monitored for is handed to the classroom here, and consent.py says what it
does with it. After
`ready` and any replay, a session connection is sent `session.state`, the
question that is open (unless this student has answered it) and any
attention prompt still waiting on this student.

Every ordered server message carries a `seq` that increases monotonically
within its session or authenticated user channel. Clients track the highest
seq and stream generation they have seen and send both when reconnecting.
Events for one user alone, such as an answer receipt, carry seq 0.

Closing codes
-------------
4001  authentication required or failed
4003  not permitted to join this session, including for want of consent, or
      terms consent withdrawn while in it
4400  malformed event
4408  no auth event arrived within the timeout
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError as PydanticValidationError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.websockets import WebSocketState

from app.api.deps import AppSettings, DbSession
from app.auth.service import granted_consents, user_from_token
from app.core.security import TokenValidationError
from app.realtime.accommodations import has_accommodation
from app.realtime.classroom import classroom
from app.realtime.event_limit import CLOSE_RATE_LIMITED, MAX_SOCKETS_PER_USER, EventLimit
from app.realtime.hub import CLOSE_TRY_AGAIN_LATER, Connection, hub
from app.realtime.rooms import Refusal
from app.realtime.signals import Throttle
from app.schemas.events import (
    AiControls,
    AnswerSubmitPayload,
    AttentionSignalPayload,
    AuthPayload,
    ClientEventType,
    PanelVisibilityPayload,
    PromptAckPayload,
    RoomConfirmPayload,
    ServerEvent,
    ServerEventType,
    parse_client_event,
)
from app.schemas.identity import ConsentType, Role
from app.schemas.session import SessionStatus
from app.services.consideration import in_force
from app.services.session_lifecycle import joinable_session

log = logging.getLogger("clip.ws")

router = APIRouter()

CLOSE_UNAUTHENTICATED = 4001
CLOSE_FORBIDDEN = 4003
CLOSE_BAD_EVENT = 4400
CLOSE_AUTH_TIMEOUT = 4408

# A socket that connects and then says nothing would otherwise hold a slot open
# for the lifetime of the process.
AUTH_TIMEOUT_SECONDS = 10

# How many attention signals a socket may send together, as a tab does when it
# wakes, before the interval in the settings applies.
SIGNAL_BURST = 5
# A student confirms a room once, or again after moving.
ROOM_CONFIRM_EVERY_SECONDS = 2.0
ROOM_CONFIRM_BURST = 3
# A throttled sender is told so at most this often.
THROTTLE_ERROR_EVERY_SECONDS = 10.0

# The largest frame a client may send, text or binary. The biggest legitimate
# event is a free-text answer (MAX_FREE_TEXT_LENGTH characters) in its envelope.
# Anything larger is not a client of ours -- in particular, not a frame of video
# or audio, which this server never accepts -- and the socket is closed.
MAX_FRAME_BYTES = 64 * 1024
CLOSE_TOO_BIG = 1009


async def _throttled(websocket: WebSocket, throttle: Throttle, event: str) -> bool:
    """Whether this socket is sending `event` too often. Its frame is then
    dropped before it can take the session's lock, and the sender is told,
    once for a whole burst."""
    if throttle.allow():
        return False
    if throttle.should_tell(THROTTLE_ERROR_EVERY_SECONDS):
        await _send(
            websocket,
            ServerEventType.ERROR,
            {"code": "RATE_LIMITED", "detail": f"{event} is being sent too often"},
        )
    return True


async def _send(
    websocket: WebSocket,
    event_type: ServerEventType,
    data: dict,
) -> None:
    """Send a connection-scoped message.

    seq is 0 because these are not part of a session's ordered stream; clients
    only track gaps in events that carry a non-zero seq.

    The hub closes a socket from another task when a delivery to it fails. A
    ping already on its way was then answered on a closed socket, Starlette
    raised RuntimeError, and the endpoint logged a traceback for what is an
    ordinary disconnect. It is reported as the disconnect it is instead. No
    await separates the check from the send, so the state cannot change between.
    """
    if websocket.application_state is not WebSocketState.CONNECTED:
        raise WebSocketDisconnect(code=CLOSE_TRY_AGAIN_LATER)

    event = ServerEvent(
        type=event_type,
        seq=0,
        ts=datetime.now(UTC),
        data=data,
    )

    await websocket.send_json(event.model_dump(mode="json"))


async def _receive_event(
    websocket: WebSocket,
) -> dict[str, Any] | None:
    """Receive one frame and return it as a JSON object.

    Binary frames, invalid JSON and JSON values that are not objects are
    treated as protocol errors rather than server faults.

    Raises WebSocketDisconnect when the peer has disconnected.
    """

    message = await websocket.receive()

    if message["type"] == "websocket.disconnect":
        raise WebSocketDisconnect(
            message.get("code", 1005),
            message.get("reason"),
        )

    text = message.get("text")
    binary = message.get("bytes")

    if (text is not None and len(text.encode("utf-8", errors="ignore")) > MAX_FRAME_BYTES) or (
        binary is not None and len(binary) > MAX_FRAME_BYTES
    ):
        await websocket.close(code=CLOSE_TOO_BIG, reason="frame too large")
        raise WebSocketDisconnect(CLOSE_TOO_BIG, "frame too large")

    if text is None:
        return None

    try:
        raw = json.loads(text)
    except json.JSONDecodeError:
        return None

    return raw if isinstance(raw, dict) else None


async def _authenticate(
    websocket: WebSocket,
    settings: AppSettings,
    db: AsyncSession,
) -> tuple[UUID, Role, UUID | None, int | None, UUID | None] | None:
    """Read and validate the opening auth event.

    Development resolves JWT users from the local Cyber 1 identities.
    Production resolves JWT users through Nour's persisted User table.
    """

    try:
        raw = await asyncio.wait_for(
            _receive_event(websocket),
            AUTH_TIMEOUT_SECONDS,
        )
    except TimeoutError:
        await websocket.close(
            code=CLOSE_AUTH_TIMEOUT,
            reason="no auth event received",
        )
        return None
    except WebSocketDisconnect:
        return None

    if raw is None:
        await websocket.close(
            code=CLOSE_BAD_EVENT,
            reason="malformed event",
        )
        return None

    # The first valid protocol event must be authentication.
    if raw.get("type") != ClientEventType.AUTH.value:
        try:
            parse_client_event(raw)
        except PydanticValidationError:
            await websocket.close(
                code=CLOSE_BAD_EVENT,
                reason="malformed event",
            )
            return None

        await websocket.close(
            code=CLOSE_UNAUTHENTICATED,
            reason="auth required first",
        )
        return None

    try:
        _event_type, payload = parse_client_event(raw)
    except PydanticValidationError:
        await websocket.close(
            code=CLOSE_BAD_EVENT,
            reason="malformed auth payload",
        )
        return None

    if not isinstance(payload, AuthPayload):
        await websocket.close(
            code=CLOSE_BAD_EVENT,
            reason="malformed auth payload",
        )
        return None

    try:
        user = await user_from_token(
            payload.token,
            settings,
            db,
        )
    except TokenValidationError as exc:
        log.warning(
            ("security_event=TOKEN_REJECTED transport=websocket reason=%s"),
            str(exc),
        )

        await websocket.close(
            code=CLOSE_UNAUTHENTICATED,
            reason="authentication failed",
        )

        return None

    return user.id, user.role, payload.session_id, payload.last_seq, payload.stream_id


@router.websocket("/ws/session")
async def session_socket(
    websocket: WebSocket,
    settings: AppSettings,
    db: DbSession,
) -> None:
    await websocket.accept()

    identity = await _authenticate(
        websocket,
        settings,
        db,
    )

    if identity is None:
        return

    user_id, role, session_id, last_seq, stream_id = identity

    welcome = None
    recorded: SessionStatus | None = None
    if session_id is not None:
        # A valid JWT alone does not authorize an arbitrary session.
        try:
            read_at = classroom.consents.version(user_id)
            consents = classroom.admit_consents(
                user_id, await granted_consents(user_id, settings, db), read_at
            )
            if ConsentType.TERMS not in consents:
                row = None
                refused = "consent_required"
            else:
                row = await joinable_session(db, user_id, role, session_id)
                refused = "not_a_session_member"
                if row is not None:
                    if row.status != SessionStatus.ENDED.value:
                        # A class not yet running still shows its switches.
                        classroom.remember_ai(row.session_id, AiControls.of(row))
                    await classroom.restore(db, row)
                    if role is Role.STUDENT:
                        standing = await has_accommodation(db, user_id)
                        granted = None if standing else await in_force(db, user_id)
                        classroom.accommodations.set(
                            user_id,
                            standing or granted is not None,
                            until=granted.until if granted else None,
                        )
        except Exception:
            log.exception("could not check membership of session %s", session_id)
            await websocket.close(
                code=CLOSE_TRY_AGAIN_LATER,
                reason="session unavailable, try again",
            )
            return
        if row is None:
            log.warning(
                (
                    "security_event=ACCESS_DENIED "
                    "transport=websocket "
                    "user_id=%s "
                    "session_id=%s "
                    "reason=%s"
                ),
                user_id,
                session_id,
                refused,
            )
            await websocket.close(
                code=CLOSE_FORBIDDEN,
                reason=(
                    "consent required"
                    if refused == "consent_required"
                    else "not permitted to join this session"
                ),
            )
            return
        recorded = SessionStatus(row.status)

        async def welcome() -> list[tuple[ServerEventType, dict]]:
            return classroom.welcome(session_id, recorded, user_id, role)

    # The socket lives for the whole class. Its database session must not
    # hold a pooled connection that long, or forty students exhaust the pool.
    await db.close()

    connection = Connection(
        websocket,
        user_id=user_id,
        session_id=session_id,
        role=role,
    )

    # The session this socket joined, and its status when admitted. Set once
    # it has joined, so its departure is reported exactly once, even when
    # the hub dropped it first.
    seat: tuple[UUID, SessionStatus] | None = None

    # Per socket, so one student's broken client costs nobody else anything.
    signals = Throttle(settings.attention_signal_min_interval_seconds, SIGNAL_BURST, time.monotonic)
    rooms = Throttle(ROOM_CONFIRM_EVERY_SECONDS, ROOM_CONFIRM_BURST, time.monotonic)

    try:
        if not await hub.connect(
            connection, last_seq, stream_id, welcome, max_per_user=MAX_SOCKETS_PER_USER
        ):
            return
        if session_id is not None and ConsentType.TERMS not in classroom.consents.granted(user_id):
            # Withdrawn while this socket was being admitted, too late for the
            # withdrawal itself to find it.
            await websocket.close(code=CLOSE_FORBIDDEN, reason="consent withdrawn")
            return
        if session_id is not None and recorded is not None:
            seat = (session_id, recorded)
            await classroom.arrived(session_id, user_id, role, recorded)

        limit = EventLimit()
        while True:
            raw = await _receive_event(websocket)

            if not limit.allow():
                log.warning("security_event=RATE_LIMITED transport=websocket user_id=%s", user_id)
                await websocket.close(code=CLOSE_RATE_LIMITED, reason="too many events")
                return

            if raw is None:
                await _send(
                    websocket,
                    ServerEventType.ERROR,
                    {
                        "code": "MALFORMED_EVENT",
                        "detail": "expected a JSON object",
                    },
                )
                continue

            try:
                event_type, payload = parse_client_event(raw)
            except PydanticValidationError as exc:
                await _send(
                    websocket,
                    ServerEventType.ERROR,
                    {
                        "code": "MALFORMED_EVENT",
                        "detail": (f"{exc.error_count()} invalid field(s)"),
                    },
                )
                continue

            if event_type is ClientEventType.PING:
                await _send(
                    websocket,
                    ServerEventType.PONG,
                    {},
                )
                continue

            if isinstance(payload, PanelVisibilityPayload):
                if session_id is not None and role is Role.STUDENT:
                    connection.panel_reported = True
                    connection.panel_seen_at = datetime.now(UTC) if payload.visible else None
                    connection.panel_hidden = not payload.visible
                continue

            if isinstance(payload, AnswerSubmitPayload | PromptAckPayload):
                if session_id is None:
                    await _send(
                        websocket,
                        ServerEventType.ERROR,
                        {
                            "code": "NOT_IN_SESSION",
                            "detail": f"join a session to send {event_type}",
                        },
                    )
                elif isinstance(payload, PromptAckPayload):
                    if not await classroom.acknowledge_prompt(session_id, user_id, payload):
                        # Usually an acknowledgement that crossed the prompt's
                        # expiry in flight. The client can drop the prompt.
                        await _send(
                            websocket,
                            ServerEventType.ERROR,
                            {"code": "PROMPT_NOT_OPEN", "detail": "that prompt is no longer open"},
                        )
                else:
                    # Sends the receipt, then any feedback, to every tab the
                    # student has open.
                    await classroom.submit(session_id, user_id, role, payload)
                continue

            if isinstance(payload, AttentionSignalPayload):
                # Optional client-side evidence for engagement scoring. Kept
                # only for a student connected to a running session who has
                # consented to engagement monitoring.
                if await _throttled(websocket, signals, "signal.attention"):
                    continue
                if (
                    session_id is not None
                    and role is Role.STUDENT
                    and not classroom.consents.monitored(user_id)
                ):
                    await _send(
                        websocket,
                        ServerEventType.ERROR,
                        {
                            "code": "CONSENT_REQUIRED",
                            "detail": "engagement monitoring consent has not been granted",
                        },
                    )
                elif session_id is None or not await classroom.record_attention(
                    session_id, user_id, payload
                ):
                    await _send(
                        websocket,
                        ServerEventType.ERROR,
                        {
                            "code": "NOT_IN_SESSION",
                            "detail": "only a student in a running session sends signal.attention",
                        },
                    )
                continue

            if isinstance(payload, RoomConfirmPayload):
                # The student's own word for which breakout room they are in.
                if await _throttled(websocket, rooms, "room.confirm"):
                    continue
                refused = (
                    Refusal.NOT_IN_SESSION
                    if session_id is None or role is not Role.STUDENT
                    else await classroom.confirm_room(session_id, user_id, payload)
                )
                if refused is not None:
                    await _send(
                        websocket,
                        ServerEventType.ERROR,
                        {"code": refused.value, "detail": refused.detail},
                    )
                continue

            # Every event type in the contract is handled above. This is for
            # one added to the contract before its handler.
            await _send(
                websocket,
                ServerEventType.ERROR,
                {
                    "code": "NOT_IMPLEMENTED",
                    "detail": f"{event_type.value} is not handled yet",
                },
            )

    except WebSocketDisconnect:
        pass
    except Exception:
        log.exception(
            "websocket failed for user %s",
            user_id,
        )
    finally:
        await hub.leave(connection)
        if seat is not None:
            joined, admitted_as = seat
            await classroom.departed(joined, user_id, role, admitted_as)
