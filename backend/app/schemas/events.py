"""WebSocket event contract.

Every live message is a JSON object with a `type` discriminator and a `data`
payload. Both directions are versioned together with the REST API.

Ordering and replay
-------------------
Server events carry a monotonically increasing `seq` per session or user
channel. A client that reconnects sends `last_seq` and the stream generation
from READY so the server can replay what it missed without confusing a
restarted counter for the previous process. Events meant for one user alone,
such as an answer receipt or an attention prompt, carry seq 0 and are not
replayed, so they never open a gap in anyone else's stream.

Privacy
-------
`signal.attention` carries derived numbers only: a gaze ratio and a speaking
boolean. Raw frames and audio never leave the student's device, and no event
type is capable of carrying them.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.content import MaterialStatus
from app.schemas.question_interaction import Index, PublicInteraction
from app.schemas.session import EngagementStatus, SessionStatus, ShownText

# Client to server fields are the one part of this contract an unauthenticated
# or hostile caller controls, so the string ones are bounded here. Without a
# limit a single frame can carry megabytes into whatever stores it in Phase 3.
MAX_TOKEN_LENGTH = 4096
MAX_FREE_TEXT_LENGTH = 4000
MAX_ROOM_LABEL_LENGTH = 100

# An attention window is a summary of the last few seconds. An hour is already
# far past anything the client sends and rules out a value that would swamp a
# per-second average.
MAX_ATTENTION_WINDOW_SECONDS = 3600.0


class QuestionCloseReason(StrEnum):
    WINDOW_ELAPSED = "window_elapsed"
    LECTURER_CLOSED = "lecturer_closed"
    SESSION_ENDED = "session_ended"


class AlertKind(StrEnum):
    TOPIC_DIFFICULTY = "topic_difficulty"
    STUDENT_DISENGAGEMENT = "student_disengagement"
    BREAKOUT_INACTIVE = "breakout_inactive"


class MaterialStage(StrEnum):
    VALIDATING = "validating"
    EXTRACTING = "extracting"
    CHUNKING = "chunking"
    EMBEDDING = "embedding"
    GENERATING = "generating"
    DONE = "done"
    FAILED = "failed"

    @property
    def material_status(self) -> MaterialStatus:
        """What the material list reports for a material at this stage."""
        if self is MaterialStage.DONE:
            return MaterialStatus.COMPLETED
        if self is MaterialStage.FAILED:
            return MaterialStatus.FAILED
        return MaterialStatus.PROCESSING


class RoomStatus(StrEnum):
    """UNKNOWN is distinct from QUIET: absent data is not evidence of silence."""

    ACTIVE = "active"
    QUIET = "quiet"
    NEEDS_ATTENTION = "needs_attention"
    UNKNOWN = "unknown"


class ClientEventType(StrEnum):
    AUTH = "auth"
    PING = "ping"
    ANSWER_SUBMIT = "answer.submit"
    PROMPT_ACK = "prompt.ack"
    SIGNAL_ATTENTION = "signal.attention"
    ROOM_CONFIRM = "room.confirm"
    PANEL_VISIBILITY = "panel.visibility"


class ServerEventType(StrEnum):
    READY = "ready"
    PONG = "pong"
    SESSION_STATE = "session.state"
    QUESTION_DELIVERED = "question.delivered"
    QUESTION_CLOSED = "question.closed"
    ANSWER_RECEIPT = "answer.receipt"
    FEEDBACK_RESULT = "feedback.result"
    PROMPT_ATTENTION = "prompt.attention"
    ENGAGEMENT_UPDATE = "engagement.update"
    ALERT_RAISED = "alert.raised"
    MATERIAL_PROGRESS = "material.progress"
    ROOM_STATUS = "room.status"
    ROOM_ASSIGNED = "room.assigned"
    SESSION_ENDING = "session.ending"
    ERROR = "error"


# --------------------------------------------------------------------------
# Client to server
# --------------------------------------------------------------------------


class AuthPayload(BaseModel):
    # The first frame an unauthenticated socket sends, so both fields are
    # bounded before anything reads them.
    token: str = Field(max_length=MAX_TOKEN_LENGTH)
    session_id: UUID | None = None
    last_seq: int | None = Field(
        default=None,
        ge=0,
        description="Highest seq already received. Triggers replay on reconnect.",
    )
    stream_id: UUID | None = Field(
        default=None,
        description="Sequence-stream generation received in the previous ready event.",
    )


class AnswerSubmitPayload(BaseModel):
    question_id: UUID
    # Exactly one is set, enforced below. MCQ ships first; free text is added
    # over the same path.
    selected_option: int | None = Field(default=None, ge=0)
    # min_length matters as much as max: an empty string satisfies "exactly one
    # is set" while carrying no answer at all.
    free_text: str | None = Field(default=None, min_length=1, max_length=MAX_FREE_TEXT_LENGTH)
    answer_order: list[Index] | None = Field(default=None, min_length=2, max_length=8)
    client_elapsed_ms: int = Field(
        ge=0, description="Time from delivery to submit, measured on the client."
    )

    @model_validator(mode="after")
    def _exactly_one_answer(self) -> AnswerSubmitPayload:
        """A submission with neither field is not an answer, and one with both
        has no defined meaning.

        The comment above claimed this invariant without enforcing it, which
        left the Phase 3 handler to discover an empty submission at scoring
        time and decide what a half-answered question counts as.
        """
        answered = sum(
            value is not None for value in (self.selected_option, self.free_text, self.answer_order)
        )
        if answered != 1:
            raise ValueError("set exactly one of selected_option, free_text or answer_order")
        return self


class PromptAckPayload(BaseModel):
    prompt_id: UUID
    dismissed: bool = False


class AttentionSignalPayload(BaseModel):
    """Derived indicators only. Computed on the student's device.

    Closed to anything else: a client that sends a field this does not name
    (a frame, a landmark list, an identifier) is refused, not quietly ignored,
    so nothing outside the allowlist can ride in on a valid event.
    """

    model_config = ConfigDict(extra="forbid")

    gaze_on_screen_ratio: float | None = Field(default=None, ge=0.0, le=1.0)
    face_present: bool | None = None
    speaking: bool | None = Field(default=None, description="Voice activity, not speech content.")
    window_seconds: float = Field(
        gt=0.0,
        le=MAX_ATTENTION_WINDOW_SECONDS,
        description="Period these values summarise.",
    )


class RoomConfirmPayload(BaseModel):
    """Student's one-tap confirmation of which breakout room they are in.

    This is the authoritative mapping, not a correction to one.
    """

    room_label: str = Field(min_length=1, max_length=MAX_ROOM_LABEL_LENGTH)


class PanelVisibilityPayload(BaseModel):
    visible: bool


class ClientEvent(BaseModel):
    type: ClientEventType
    data: dict[str, Any] = Field(default_factory=dict)


# --------------------------------------------------------------------------
# Server to client
# --------------------------------------------------------------------------


MIN_CHECKPOINT_MINUTES, MAX_CHECKPOINT_MINUTES = 3, 90
MIN_ANSWER_SECONDS, MAX_ANSWER_SECONDS = 10, 300


class AiControls(BaseModel):
    """The lecturer's AI switches for one class. Each is on unless turned off."""

    model_config = ConfigDict(from_attributes=True)

    auto_checkpoints: bool = Field(
        default=True,
        description="Checkpoints go out on C.L.I.P's own timer. Off: only the lecturer sends them.",
    )
    learning_assistant: bool = Field(
        default=True, description="Students may ask the learning assistant (tutor chat)."
    )
    refocus_nudges: bool = Field(
        default=True,
        description="Students may get private prompts when they seem to have drifted off.",
    )
    engagement_estimates: bool = Field(
        default=True,
        description="Camera and microphone indicators, and engagement scoring, for the class.",
    )
    checkpoint_minutes: int | None = Field(
        default=None,
        ge=MIN_CHECKPOINT_MINUTES,
        le=MAX_CHECKPOINT_MINUTES,
        description="Roughly how many minutes between automatic checkpoints. Empty: the "
        "deployment's usual spacing.",
    )
    answer_seconds: int | None = Field(
        default=None,
        ge=MIN_ANSWER_SECONDS,
        le=MAX_ANSWER_SECONDS,
        description="How long students have to answer a checkpoint. Empty: the deployment's "
        "usual window.",
    )

    @classmethod
    def of(cls, row: object) -> AiControls:
        """The switches stored on a session or course row. A row without them,
        such as one built by a test, has every switch on."""
        return cls(
            auto_checkpoints=getattr(row, "ai_auto_checkpoints", True),
            learning_assistant=getattr(row, "ai_learning_assistant", True),
            refocus_nudges=getattr(row, "ai_refocus_nudges", True),
            engagement_estimates=getattr(row, "ai_engagement_estimates", True),
            checkpoint_minutes=getattr(row, "checkpoint_minutes", None),
            answer_seconds=getattr(row, "answer_seconds", None),
        )


class SessionStatePayload(BaseModel):
    """Sent on join and whenever the session changes state, so a client that
    connects late renders the right thing without polling."""

    session_id: UUID
    status: SessionStatus
    participant_count: int = Field(description="Students connected now, each counted once.")
    active_question_id: UUID | None = None
    questions_delivered: int = 0
    paused: bool = Field(
        default=False,
        description="An active session the lecturer has paused. No question goes out until "
        "it resumes; one already open runs to the end of its window.",
    )
    ai: AiControls = Field(
        default_factory=AiControls,
        description="The lecturer's AI switches for the class, so students' pages hide what "
        "is off.",
    )


class QuestionDeliveredPayload(BaseModel):
    question_id: UUID
    prompt: str
    options: list[str] | None = Field(default=None, description="Multiple-choice options.")
    interaction: PublicInteraction | None = None
    closes_at: datetime
    window_seconds: int
    source_slide: int | None = None
    source_label: Literal["Page", "Slide", "Section"] | None = Field(
        default=None,
        description="What source_slide numbers. Word and text files are numbered by section. "
        "Null when not known.",
    )


class QuestionClosedPayload(BaseModel):
    """The response window has shut. Students stop being able to answer; the
    lecturer panel switches from a countdown to results."""

    question_id: UUID
    reason: QuestionCloseReason
    respondents: int
    eligible: int


class AnswerReceiptPayload(BaseModel):
    """Immediate acknowledgement that a submission was stored.

    Sent before any scoring. Free-text classification takes around 11 seconds
    for a full cohort, so the student must see confirmation now rather than
    waiting for a result.
    """

    question_id: UUID
    accepted: bool
    received_at: datetime
    reason: str | None = Field(default=None, description="Set when accepted is false.")


class FeedbackResultPayload(BaseModel):
    question_id: UUID
    correct: bool | None = Field(default=None, description="Null while free text is classifying.")
    explanation: str | None = None
    source_slide: int | None = None
    source_label: Literal["Page", "Slide", "Section"] | None = Field(
        default=None,
        description="What source_slide numbers. Word and text files are numbered by section. "
        "Null when not known.",
    )


class AttentionPromptPayload(BaseModel):
    """A private nudge to one student. Never visible to the class, and it does
    not contribute to comprehension, only to engagement and presence."""

    prompt_id: UUID
    message: str
    expires_at: datetime
    escalation: int = Field(
        default=1, ge=1, description="Which consecutive prompt this is for the student."
    )


class EngagementUpdatePayload(BaseModel):
    """Engagement only. Comprehension is a separate concept and is never merged
    into this number."""

    score: float | None = Field(default=None, ge=0.0, le=1.0)
    status: EngagementStatus
    confidence: float = Field(ge=0.0, le=1.0)


class AlertRaisedPayload(BaseModel):
    """An alert for the lecturer, with why it was raised and what to do.

    Every alert carries a reason, an explanation and a recommendation, none of
    them blank, so the lecturer can see why it was raised and how far to trust
    it. See app/services/ai_explainability.py for how each is built.
    """

    alert_id: UUID
    kind: AlertKind
    message: ShownText
    reason: ShownText = Field(
        description="Plain-language justification, built from the counts behind the alert."
    )
    confidence: float = Field(ge=0.0, le=1.0)
    explanation: ShownText = Field(
        description="A fuller account. A model's, once screened, else the automatic one."
    )
    explanation_source: Literal["ai", "fallback"] = Field(
        description="Whether the explanation was written by a model or is the automatic fallback."
    )
    confidence_reasons: list[ShownText] = Field(
        default_factory=list, description="Why the confidence is what it is."
    )
    recommendation: ShownText = Field(description="What the lecturer might do about it.")


class MaterialProgressPayload(BaseModel):
    material_id: UUID
    stage: MaterialStage
    percent: int = Field(ge=0, le=100)
    message: str | None = None


class RoomStatusPayload(BaseModel):
    """Breakout room activity, derived from voice-activity detection and task
    interaction. Carries no audio, no transcript and no speech content."""

    room_label: str
    status: RoomStatus
    members: int
    speaking_now: int = Field(description="How many members are currently speaking.")
    silence_seconds: int
    task_interactions: int = 0


class RoomAssignedPayload(BaseModel):
    """The breakout room the lecturer put this student in, sent only to that
    student. room_label null means the rooms are closed: back to the main
    meeting. C.L.I.P cannot move anyone in Teams; this says where to go."""

    room_label: str | None = Field(default=None, max_length=MAX_ROOM_LABEL_LENGTH)


class SessionEndingPayload(BaseModel):
    """Sent to staff only. The linked Teams call has emptied, or its lecturer
    has left it, and the class will end on its own at ends_at unless the
    lecturer keeps it running. ends_at null means the wait is over without an
    end: someone rejoined, or the lecturer chose to keep the class running."""

    reason: Literal["everyone_left", "lecturer_left"] | None = None
    ends_at: datetime | None = None


class ReadyPayload(BaseModel):
    """Handshake complete. The client may start sending events."""

    user_id: UUID
    session_id: UUID | None = None
    resumed_from_seq: int | None = Field(
        default=None, description="Set when the server continued the requested sequence stream."
    )
    stream_id: UUID | None = Field(
        default=None,
        description="Generation identifier for reconnecting to this ordered stream.",
    )


class ErrorPayload(BaseModel):
    code: str
    detail: str | None = None


class ServerEvent(BaseModel):
    type: ServerEventType
    seq: int = Field(description="Monotonic per channel. Clients use it to detect gaps.")
    ts: datetime
    data: dict[str, Any] = Field(default_factory=dict)


# Every event type maps to the model describing its `data`. None means the event
# carries no payload. A test asserts this covers both enums, so an event cannot
# be declared without also declaring its shape.
CLIENT_PAYLOADS: dict[ClientEventType, type[BaseModel] | None] = {
    ClientEventType.AUTH: AuthPayload,
    ClientEventType.PING: None,
    ClientEventType.ANSWER_SUBMIT: AnswerSubmitPayload,
    ClientEventType.PROMPT_ACK: PromptAckPayload,
    ClientEventType.SIGNAL_ATTENTION: AttentionSignalPayload,
    ClientEventType.ROOM_CONFIRM: RoomConfirmPayload,
    ClientEventType.PANEL_VISIBILITY: PanelVisibilityPayload,
}


def parse_client_event(raw: dict[str, Any]) -> tuple[ClientEventType, BaseModel | None]:
    """Validate an inbound message and its payload against the registry.

    Envelope validation alone only proves `type` is known, so without this a
    malformed `answer.submit` reaches a handler and fails there instead of at
    the boundary. Raises pydantic.ValidationError for the caller to translate
    into a close code or an error event.
    """
    event = ClientEvent.model_validate(raw)
    model = CLIENT_PAYLOADS[event.type]
    return event.type, model.model_validate(event.data) if model else None


SERVER_PAYLOADS: dict[ServerEventType, type[BaseModel] | None] = {
    ServerEventType.READY: ReadyPayload,
    ServerEventType.PONG: None,
    ServerEventType.SESSION_STATE: SessionStatePayload,
    ServerEventType.QUESTION_DELIVERED: QuestionDeliveredPayload,
    ServerEventType.QUESTION_CLOSED: QuestionClosedPayload,
    ServerEventType.ANSWER_RECEIPT: AnswerReceiptPayload,
    ServerEventType.FEEDBACK_RESULT: FeedbackResultPayload,
    ServerEventType.PROMPT_ATTENTION: AttentionPromptPayload,
    ServerEventType.ENGAGEMENT_UPDATE: EngagementUpdatePayload,
    ServerEventType.ALERT_RAISED: AlertRaisedPayload,
    ServerEventType.MATERIAL_PROGRESS: MaterialProgressPayload,
    ServerEventType.ROOM_STATUS: RoomStatusPayload,
    ServerEventType.ROOM_ASSIGNED: RoomAssignedPayload,
    ServerEventType.SESSION_ENDING: SessionEndingPayload,
    ServerEventType.ERROR: ErrorPayload,
}
