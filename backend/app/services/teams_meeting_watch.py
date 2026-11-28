"""C.L.I.P in every lecturer's Teams meetings, without anyone adding it.

Owner: General CS, Phase 8.

Until now a lecturer had to open each Teams meeting, add C.L.I.P from Apps,
and either pick the class in the side panel or paste the meeting's link on
the website. With TEAMS_AUTO_JOIN_ENABLED, a background sweep does the first
part for them:

- Every few minutes it reads the coming days of each linked lecturer's
  calendar from Microsoft Graph (Calendars.Read), keeping only Teams
  meetings they organise whose title names one of their courses. Staff
  meetings, one-to-ones and anything else without a course code in its
  title are left alone; a lecturer can still add C.L.I.P to one by hand.
- It installs C.L.I.P into each such meeting's chat
  (TeamsAppInstallation.ReadWriteSelfForChat.All) and pins the C.L.I.P tab
  (TeamsTab.ReadWriteSelfForChat.All), so the meeting has the side panel for
  everyone and the bot hears the meeting start and people join.
- It tells the lecturer in their Teams activity feed (TeamsActivity.Send)
  which class the meeting will run. The notice opens the C.L.I.P tab in that
  meeting.
- A class meeting that ends up with two C.L.I.P tabs, because someone added
  it again from Apps, has the extra one removed on the next sweep, so the
  call shows one C.L.I.P icon. The last one is never removed.

Everything after that is what already happens once C.L.I.P is in a meeting
(teams_meeting_flow): the meeting starting starts the class its title names,
and students joining a running class get C.L.I.P opened for them.

Progress is kept in teams_auto_join, written before the tab is pinned, so a
restart resumes a half-finished meeting rather than losing it. A meeting
whose tab is pinned is done and never touched again, so a lecturer who
removes C.L.I.P from it keeps it removed. A meeting the bot already knows
without a row was added by hand and is left alone. Each step is best
effort: a meeting whose chat Teams has not created yet, or whose tab failed,
is tried again on the next sweep, and a failed notice is not retried.

The tenant's administrator grants the Graph permissions above as
application permissions, with admin consent. Without them the sweep logs
the refusal and does nothing else.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import quote, urlencode
from uuid import UUID

import httpx
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings, get_settings
from app.core.database import get_session_factory
from app.core.errors import ClipError
from app.models.teams_auto_join import TeamsAutoJoin
from app.models.teams_meeting_reference import TeamsMeetingReference
from app.models.teams_user_mapping import TeamsUserMapping
from app.models.user import User
from app.schemas.meetings import meeting_id_for_thread
from app.services import session_lifecycle
from app.services.course_membership import my_courses
from app.services.meeting_organiser import thread_in
from app.services.teams_meeting_flow import course_in_title
from app.services.teams_notifications import panel_url
from app.services.transcript_minutes import graph_token

log = logging.getLogger("clip.teams.watch")

GRAPH = "https://graph.microsoft.com/v1.0"
# The bot's resource-specific permissions in a meeting chat, as the manifest
# asks for them. Granted on install, since nobody is there to consent.
CHAT_PERMISSIONS = [
    ("OnlineMeeting.ReadBasic.Chat", "Application"),
    ("OnlineMeetingParticipant.Read.Chat", "Application"),
    ("OnlineMeetingNotification.Send.Chat", "Application"),
    ("MeetingStage.Write.Chat", "Delegated"),
]
# The tab the side panel opens, as TeamsConfigPage saves it.
TAB_ENTITY = "clip.meeting"
TAB_NAME = "C.L.I.P"
ACTIVITY_TYPE = "meetingReady"
MAX_EVENTS = 100
CALENDAR_FIELDS = "subject,isOnlineMeeting,onlineMeeting,isOrganizer,isCancelled"
# A short join link (teams.microsoft.com/meet/<number>) names the meeting by
# number only. The invitation in the event's body carries the same number, and
# the event's onlineMeeting carries the full link with the meeting's chat.
SHORT_LINK_FIELDS = "body,onlineMeeting,isOnlineMeeting,isCancelled"
# The application permissions the sweep needs. Missing ones are named in the
# log once, so an administrator can see why nothing happens.
REQUIRED_ROLES = (
    "Calendars.Read",
    "TeamsAppInstallation.ReadWriteSelfForChat.All",
    "TeamsTab.ReadWriteSelfForChat.All",
    "TeamsActivity.Send",
)
# Pages of calendar read per lecturer per sweep; 2,000 events at 100 a page.
MAX_PAGES = 20


@dataclass(frozen=True)
class Meeting:
    thread: str
    subject: str


def upcoming_meetings(events: object) -> list[Meeting]:
    """The Teams meetings in a calendarView page that its owner organises,
    once each: a recurring meeting's occurrences share one chat."""
    found: dict[str, Meeting] = {}
    for event in events if isinstance(events, list) else []:
        if not isinstance(event, dict) or event.get("isCancelled"):
            continue
        if not event.get("isOrganizer") or not event.get("isOnlineMeeting"):
            continue
        online = event.get("onlineMeeting")
        join_url = online.get("joinUrl") if isinstance(online, dict) else None
        thread = thread_in(join_url) if isinstance(join_url, str) else None
        if thread is None or thread in found:
            continue
        subject = event.get("subject")
        subject = subject.strip()[:200] if isinstance(subject, str) and subject.strip() else ""
        found[thread] = Meeting(thread=thread, subject=subject or "Teams meeting")
    return list(found.values())


def join_url_for_number(events: object, number: str) -> str | None:
    """The full join link of the calendar event whose invitation carries this
    short-link meeting number, or None. Only a full link names the meeting's
    chat, so an event that has only the short one does not count."""
    if not number.isdigit():
        return None
    for event in events if isinstance(events, list) else []:
        if not isinstance(event, dict) or event.get("isCancelled"):
            continue
        body = event.get("body")
        text = body.get("content") if isinstance(body, dict) else None
        if not isinstance(text, str):
            continue
        # The invitation shows the number in groups ("Meeting ID: 123 456 789").
        compact = "".join(text.split())
        if f"/meet/{number}" not in compact and f":{number}" not in compact:
            continue
        online = event.get("onlineMeeting")
        join_url = online.get("joinUrl") if isinstance(online, dict) else None
        if isinstance(join_url, str) and thread_in(join_url):
            return join_url
    return None


def missing_roles(token: str) -> list[str]:
    """The application permissions this token lacks for the sweep. Reads
    the token's own claims; it is not verified, and is not used to decide
    anything but what to log."""
    try:
        claims = token.split(".")[1]
        roles = json.loads(base64.urlsafe_b64decode(claims + "=" * (-len(claims) % 4)))
        granted = set(roles.get("roles") or [])
    except (IndexError, ValueError, AttributeError, TypeError):
        return list(REQUIRED_ROLES)
    return [role for role in REQUIRED_ROLES if role not in granted]


def tab_deep_link(app_id: str, thread: str) -> str:
    """A Teams link that opens the C.L.I.P tab in this meeting's chat."""
    context = json.dumps({"chatId": thread, "contextType": "chat"}, separators=(",", ":"))
    return (
        f"https://teams.microsoft.com/l/entity/{quote(app_id, safe='')}/{TAB_ENTITY}?"
        + urlencode({"context": context})
    )


def notice_text(subject: str, code: str) -> str:
    return f"C.L.I.P is ready in {subject}. It runs as a {code} class when the meeting starts."


class Graph:
    """The few Microsoft Graph calls the sweep makes, on fixed paths only."""

    def __init__(self, client: httpx.AsyncClient, token: str) -> None:
        self.client = client
        self.headers = {"Authorization": f"Bearer {token}"}

    async def calendar(
        self, user: str, start: datetime, end: datetime, fields: str = CALENDAR_FIELDS
    ) -> list:
        prefer = 'outlook.timezone="UTC"'
        if "body" in fields:
            # Plain text: the meeting number is then not split by markup.
            prefer += ', outlook.body-content-type="text"'
        response = await self.client.get(
            f"{GRAPH}/users/{quote(user, safe='')}/calendarView",
            headers={**self.headers, "Prefer": prefer},
            params={
                "startDateTime": start.isoformat(),
                "endDateTime": end.isoformat(),
                "$select": fields,
                "$top": str(MAX_EVENTS),
            },
        )
        events: list = []
        for _ in range(MAX_PAGES):
            response.raise_for_status()
            body = response.json()
            if not isinstance(body, dict):
                break
            page = body.get("value")
            events.extend(page if isinstance(page, list) else [])
            following = body.get("@odata.nextLink")
            # The bearer token goes only to Graph itself.
            if not isinstance(following, str) or not following.startswith(f"{GRAPH}/"):
                break
            response = await self.client.get(following, headers=self.headers)
        else:
            log.warning("a lecturer's calendar has more than %d pages; the rest waits", MAX_PAGES)
        return events

    async def catalog_id(self, external_id: str) -> str | None:
        try:
            external_id = str(UUID(external_id))
        except ValueError:
            log.warning("TEAMS_APP_ID is not a GUID, so the app catalog was not searched")
            return None
        response = await self.client.get(
            f"{GRAPH}/appCatalogs/teamsApps",
            headers=self.headers,
            params={"$filter": f"externalId eq '{external_id}'"},
        )
        response.raise_for_status()
        apps = response.json().get("value", [])
        found = apps[0].get("id") if apps and isinstance(apps[0], dict) else None
        return found if isinstance(found, str) and found else None

    async def install(self, thread: str, catalog: str) -> bool:
        """Install C.L.I.P into the meeting chat. True when this call did it,
        False when it was already there; an error when the chat is not
        ready or the install is refused."""
        response = await self.client.post(
            f"{GRAPH}/chats/{quote(thread, safe='')}/installedApps",
            headers=self.headers,
            json={
                "teamsApp@odata.bind": f"{GRAPH}/appCatalogs/teamsApps/{catalog}",
                "consentedPermissionSet": {
                    "resourceSpecificPermissions": [
                        {"permissionValue": name, "permissionType": kind}
                        for name, kind in CHAT_PERMISSIONS
                    ]
                },
            },
        )
        if response.status_code == 409:
            return False
        response.raise_for_status()
        return True

    async def pin_tab(self, thread: str, catalog: str, base: str) -> None:
        tabs = f"{GRAPH}/chats/{quote(thread, safe='')}/tabs"
        if await self.dedupe_tabs(thread, catalog):
            return
        content = panel_url(base, UUID(int=0), "/teams/meeting").split("?", 1)[0]
        response = await self.client.post(
            tabs,
            headers=self.headers,
            json={
                "displayName": TAB_NAME,
                "teamsApp@odata.bind": f"{GRAPH}/appCatalogs/teamsApps/{catalog}",
                "configuration": {
                    "entityId": TAB_ENTITY,
                    "contentUrl": content,
                    "websiteUrl": content,
                },
            },
        )
        response.raise_for_status()

    async def clip_tabs(self, thread: str, catalog: str) -> list[str]:
        """The ids of the C.L.I.P tabs in a meeting's chat, in Graph's order."""
        response = await self.client.get(
            f"{GRAPH}/chats/{quote(thread, safe='')}/tabs",
            headers=self.headers,
            params={"$expand": "teamsApp"},
        )
        response.raise_for_status()
        found: list[str] = []
        for tab in response.json().get("value", []):
            app = tab.get("teamsApp") if isinstance(tab, dict) else None
            if isinstance(app, dict) and app.get("id") == catalog and tab.get("id"):
                found.append(str(tab["id"]))
        return found

    async def dedupe_tabs(self, thread: str, catalog: str) -> bool:
        """Leave one C.L.I.P tab in a meeting. Adding C.L.I.P again from Apps,
        before and during a meeting or after the sweep pinned it, gives the
        meeting a second tab and a second C.L.I.P icon in the call. True when
        the meeting has one; never removes the last one."""
        found = await self.clip_tabs(thread, catalog)
        for extra in found[1:]:
            response = await self.client.delete(
                f"{GRAPH}/chats/{quote(thread, safe='')}/tabs/{quote(extra, safe='')}",
                headers=self.headers,
            )
            if response.status_code != 404:
                response.raise_for_status()
            log.info("a second C.L.I.P tab was removed from a meeting")
        return bool(found)

    async def notify(self, thread: str, user: str, subject: str, text: str, link: str) -> None:
        response = await self.client.post(
            f"{GRAPH}/chats/{quote(thread, safe='')}/sendActivityNotification",
            headers=self.headers,
            json={
                "topic": {"source": "text", "value": subject, "webUrl": link},
                "activityType": ACTIVITY_TYPE,
                "previewText": {"content": text},
                "recipient": {
                    "@odata.type": "microsoft.graph.aadUserNotificationRecipient",
                    "userId": user,
                },
                "templateParameters": [{"name": "meeting", "value": subject}],
            },
        )
        response.raise_for_status()


class MeetingWatch:
    def __init__(self) -> None:
        self.catalog: str | None = None
        self.task: asyncio.Task | None = None
        self.roles_reported = False

    def start(self, settings: Settings) -> None:
        if settings.teams_auto_join_enabled and self.task is None:
            self.task = asyncio.create_task(self._run(), name="teams-meeting-watch")

    async def stop(self) -> None:
        if self.task is not None:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.task
            self.task = None

    async def _run(self) -> None:
        while True:
            settings = get_settings()
            try:
                async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
                    token = await graph_token(client, settings)
                    missing = missing_roles(token)
                    if missing and not self.roles_reported:
                        self.roles_reported = True
                        log.warning(
                            "Teams auto-join cannot run: the app registration lacks the "
                            "Graph application permissions %s. A tenant administrator "
                            "grants them with admin consent (docs/teams-tenant-setup.md).",
                            ", ".join(missing),
                        )
                    graph = Graph(client, token)
                    await self.sweep(settings, graph)
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 - one bad sweep must not stop the next
                log.warning("Teams meeting sweep failed: %s", type(exc).__name__)
            await asyncio.sleep(settings.teams_auto_join_interval_seconds)

    async def sweep(
        self, settings: Settings, graph: Graph, now: datetime | None = None, factory=None
    ) -> int:
        """Put C.L.I.P in the coming meetings of every linked lecturer.
        Returns how many meetings it was installed into."""
        if self.catalog is None:
            self.catalog = settings.teams_catalog_app_id or await graph.catalog_id(
                settings.teams_app_id
            )
            if self.catalog is None:
                log.warning("C.L.I.P is not in this organisation's Teams app catalog")
                return 0
        start = now or datetime.now(UTC)
        end = start + timedelta(days=settings.teams_auto_join_days)
        installed = 0
        async with (factory or get_session_factory())() as db:
            # Staff only: a student's calendar is never read.
            linked = (
                await db.execute(
                    select(TeamsUserMapping.teams_user_id, TeamsUserMapping.user_id)
                    .join(User, User.user_id == TeamsUserMapping.user_id)
                    .where(
                        func.lower(TeamsUserMapping.tenant_id) == settings.tenant_id.lower(),
                        User.role.in_(("lecturer", "admin")),
                    )
                )
            ).all()
            for teams_user, user_id in linked:
                principal = await session_lifecycle.act_as_lecturer(
                    db, user_id, "calendar", settings
                )
                if principal is None:
                    continue
                try:
                    codes = [course.code for course in await my_courses(db, principal)]
                    if not codes:
                        continue
                    events = await graph.calendar(teams_user, start - timedelta(hours=1), end)
                except (ClipError, httpx.HTTPError, ValueError) as exc:
                    await db.rollback()
                    log.warning("calendar of a lecturer not read: %s", type(exc).__name__)
                    continue
                for meeting in upcoming_meetings(events):
                    if await self._join(db, graph, settings, teams_user, meeting, codes):
                        installed += 1
        return installed

    async def _join(
        self,
        db,
        graph: Graph,
        settings: Settings,
        teams_user: str,
        meeting: Meeting,
        codes: list[str],
    ) -> bool:
        """Install and pin C.L.I.P in one class meeting. True when the
        lecturer was told about it on this call."""
        code = course_in_title(meeting.subject, codes)
        if code is None:
            # Not a class: never installed into automatically.
            return False
        assert self.catalog is not None
        row = await db.get(TeamsAutoJoin, meeting.thread)
        if row is not None and row.tab_pinned:
            # Done before; if C.L.I.P was removed since, it stays removed.
            await self._dedupe(graph, meeting.thread)
            return False
        if row is None:
            known = await db.scalar(
                select(TeamsMeetingReference.meeting_id).where(
                    TeamsMeetingReference.meeting_id == meeting_id_for_thread(meeting.thread)
                )
            )
            if known is not None:
                # Added by hand: the lecturer set this meeting up themselves.
                await self._dedupe(graph, meeting.thread)
                return False
            try:
                fresh = await graph.install(meeting.thread, self.catalog)
            except httpx.HTTPError as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                log.info(
                    "C.L.I.P not installed in a meeting yet (%s)", status or type(exc).__name__
                )
                return False
            row = TeamsAutoJoin(
                chat_thread=meeting.thread,
                tenant_id=settings.tenant_id,
                tab_pinned=False,
                notice_owed=fresh,
            )
            db.add(row)
            try:
                await db.commit()
            except IntegrityError:
                # Another worker got here first and carries it on.
                await db.rollback()
                return False
        try:
            await graph.pin_tab(meeting.thread, self.catalog, settings.teams_app_base_url)
        except (httpx.HTTPError, ValueError) as exc:
            log.warning("the C.L.I.P tab was not pinned in a meeting: %s", type(exc).__name__)
            return False
        owed = row.notice_owed
        row.tab_pinned = True
        row.notice_owed = False
        await db.commit()
        if owed:
            try:
                await graph.notify(
                    meeting.thread,
                    teams_user,
                    meeting.subject,
                    notice_text(meeting.subject, code),
                    tab_deep_link(settings.teams_app_id, meeting.thread),
                )
            except httpx.HTTPError as exc:
                log.warning("the lecturer was not told about a meeting: %s", type(exc).__name__)
        log.info("C.L.I.P is in a class meeting a lecturer organises")
        return owed

    async def _dedupe(self, graph: Graph, thread: str) -> None:
        assert self.catalog is not None
        try:
            await graph.dedupe_tabs(thread, self.catalog)
        except (httpx.HTTPError, ValueError) as exc:
            log.info("duplicate C.L.I.P tabs not checked: %s", type(exc).__name__)


watch = MeetingWatch()
