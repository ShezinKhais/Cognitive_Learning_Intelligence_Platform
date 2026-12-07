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
  it again from Apps, has the extra ones removed on the next sweep, so the
  call shows one C.L.I.P icon. The last one is never removed, and a removed
  C.L.I.P is never put back. Every sweep keeps the same tab, whatever order
  Graph lists them in, and a meeting's tabs are only ever changed by one
  sweep at a time, so two sweeps cannot each remove the tab the other kept.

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
the refusal and does nothing else; any it lacks are named in the log once.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import quote, urlencode, urlsplit
from uuid import UUID

import httpx
from sqlalchemy import func, select, text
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
from app.services.meeting_organiser import lookup_short_meeting, short_meeting_id, thread_in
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
# Pages of calendar read per lecturer per sweep; 2,000 events at 100 a page.
MAX_PAGES = 20
# The application permissions the sweep and short-link lookups need. Missing
# ones are named in the log once, so an administrator can see why nothing
# happens.
REQUIRED_ROLES = (
    "Calendars.Read",
    "OnlineMeetings.Read.All",
    "TeamsAppInstallation.ReadWriteSelfForChat.All",
    "TeamsTab.ReadWriteSelfForChat.All",
    "TeamsActivity.Send",
)


@dataclass(frozen=True)
class Meeting:
    thread: str | None
    subject: str
    short_id: str | None = None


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
        short_id = short_meeting_id(join_url) if isinstance(join_url, str) and not thread else None
        key = thread or short_id
        if key is None or key in found:
            continue
        subject = event.get("subject")
        subject = subject.strip()[:200] if isinstance(subject, str) and subject.strip() else ""
        found[key] = Meeting(thread=thread, subject=subject or "Teams meeting", short_id=short_id)
    return list(found.values())


def is_clip_tab(tab: object, catalog: str, content: str) -> bool:
    if not isinstance(tab, dict):
        return False
    app = tab.get("teamsApp")
    if isinstance(app, dict) and app.get("id") not in (None, catalog):
        return False
    # Teams can omit the expanded app for a tab saved by the organiser.
    config = tab.get("configuration")
    if not isinstance(config, dict) or config.get("entityId") != TAB_ENTITY:
        return False
    actual = config.get("contentUrl")
    if not isinstance(actual, str):
        return False
    try:
        url, expected = urlsplit(actual), urlsplit(content)
    except ValueError:
        return False
    return (url.scheme, url.netloc, url.path) == (expected.scheme, expected.netloc, expected.path)


def is_verified_clip_tab(tab: object, catalog: str, content: str) -> bool:
    """A C.L.I.P tab whose app Graph named, so it is certainly ours to remove."""
    if not is_clip_tab(tab, catalog, content):
        return False
    app = tab.get("teamsApp")  # type: ignore[union-attr]
    return isinstance(app, dict) and app.get("id") == catalog


def missing_roles(token: str) -> list[str]:
    """The application permissions this token lacks. Reads the token's own
    claims without verifying them; used only to decide what to log."""
    try:
        claims = token.split(".")[1]
        decoded = json.loads(base64.urlsafe_b64decode(claims + "=" * (-len(claims) % 4)))
        granted = set(decoded.get("roles") or [])
    except (IndexError, ValueError, AttributeError, TypeError):
        return list(REQUIRED_ROLES)
    return [role for role in REQUIRED_ROLES if role not in granted]


def _tab_content(base: str) -> str:
    """The C.L.I.P meeting tab's content URL, without its query."""
    return panel_url(base, UUID(int=0), "/teams/meeting").split("?", 1)[0]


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

    async def calendar(self, user: str, start: datetime, end: datetime) -> list:
        response = await self.client.get(
            f"{GRAPH}/users/{quote(user, safe='')}/calendarView",
            headers={**self.headers, "Prefer": 'outlook.timezone="UTC"'},
            params={
                "startDateTime": start.isoformat(),
                "endDateTime": end.isoformat(),
                "$select": "subject,isOnlineMeeting,onlineMeeting,isOrganizer,isCancelled",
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

    async def clip_tabs(self, thread: str, catalog: str, base: str) -> list[dict]:
        """The C.L.I.P tabs in a meeting's chat, as Graph describes them."""
        tabs = f"{GRAPH}/chats/{quote(thread, safe='')}/tabs"
        content = _tab_content(base)
        found: list[dict] = []
        response = await self.client.get(tabs, headers=self.headers, params={"$expand": "teamsApp"})
        for _ in range(MAX_PAGES):
            response.raise_for_status()
            body = response.json()
            if not isinstance(body, dict) or not isinstance(body.get("value"), list):
                raise ValueError("Teams did not return a complete tab list")
            found.extend(tab for tab in body["value"] if is_clip_tab(tab, catalog, content))
            following = body.get("@odata.nextLink")
            if not following:
                return found
            if not isinstance(following, str) or not following.startswith(f"{GRAPH}/"):
                raise ValueError("Teams returned an unexpected tab list URL")
            response = await self.client.get(following, headers=self.headers)
        raise ValueError("Teams returned too many tab pages")

    async def dedupe_tabs(self, thread: str, catalog: str, base: str) -> bool:
        """Leave one C.L.I.P tab in a meeting. Adding C.L.I.P again from Apps
        gives the meeting a second tab and a second C.L.I.P icon in the call.
        True when the meeting has a C.L.I.P tab; the last one is never removed.

        The tab kept does not depend on Graph's order: a tab whose app Graph
        named comes first, then the lowest id. A tab is removed only when it
        is fetched again on its own and still is a C.L.I.P tab with C.L.I.P's
        app; one Graph lists without its app is left alone. The caller holds
        the meeting's tab lock (MeetingWatch._tab_lock).
        """
        content = _tab_content(base)
        found = await self.clip_tabs(thread, catalog, base)
        named = [tab for tab in found if isinstance(tab.get("id"), str) and tab["id"]]
        if not named:
            return bool(found)
        keep = min(
            named, key=lambda tab: (not is_verified_clip_tab(tab, catalog, content), tab["id"])
        )
        chat_tabs = f"{GRAPH}/chats/{quote(thread, safe='')}/tabs"
        for tab in named:
            if tab is keep or not is_verified_clip_tab(tab, catalog, content):
                continue
            url = f"{chat_tabs}/{quote(tab['id'], safe='')}"
            current = await self.client.get(
                url, headers=self.headers, params={"$expand": "teamsApp"}
            )
            if current.status_code == 404:
                continue
            current.raise_for_status()
            if not is_verified_clip_tab(current.json(), catalog, content):
                log.info("a C.L.I.P tab changed before it was removed and was left alone")
                continue
            response = await self.client.delete(url, headers=self.headers)
            if response.status_code != 404:
                response.raise_for_status()
            log.info("a second C.L.I.P tab was removed from a meeting")
        return True

    async def pin_tab(self, thread: str, catalog: str, base: str) -> None:
        if await self.dedupe_tabs(thread, catalog, base):
            return
        tabs = f"{GRAPH}/chats/{quote(thread, safe='')}/tabs"
        content = _tab_content(base)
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
                            "Teams auto-join is missing the Graph application permissions "
                            "%s. A tenant administrator grants them with admin consent "
                            "(docs/teams/teams-tenant-setup.md).",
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
        thread = meeting.thread
        if thread is None and meeting.short_id:
            try:
                thread = await lookup_short_meeting(
                    graph.client, graph.headers, teams_user, meeting.short_id
                )
            except (httpx.HTTPError, ValueError) as exc:
                log.info("Teams calendar link could not be resolved: %s", type(exc).__name__)
        if thread is None:
            return False

        assert self.catalog is not None
        row = await db.get(TeamsAutoJoin, thread)
        if row is not None and row.tab_pinned and not row.notice_owed:
            # Done before; if C.L.I.P was removed since, it stays removed.
            await self._dedupe(db, graph, thread, settings)
            return False
        if row is None:
            known = await db.scalar(
                select(TeamsMeetingReference.meeting_id).where(
                    TeamsMeetingReference.meeting_id == meeting_id_for_thread(thread)
                )
            )
            if known is not None:
                # Added by hand: the lecturer set this meeting up themselves.
                await self._dedupe(db, graph, thread, settings)
                return False
            try:
                fresh = await graph.install(thread, self.catalog)
            except httpx.HTTPError as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                log.info(
                    "C.L.I.P not installed in a meeting yet (%s)", status or type(exc).__name__
                )
                return False
            row = TeamsAutoJoin(
                chat_thread=thread,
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
        # Keep overlapping sweeps from both listing an empty set of tabs
        # and then each creating one for the same meeting, and from changing
        # its tabs while another sweep removes duplicates on the other paths.
        await db.refresh(row, with_for_update=True)
        await self._tab_lock(db, thread)
        if not row.tab_pinned:
            try:
                await graph.pin_tab(thread, self.catalog, settings.teams_app_base_url)
            except (httpx.HTTPError, ValueError) as exc:
                await db.rollback()
                log.warning("the C.L.I.P tab was not pinned in a meeting: %s", type(exc).__name__)
                return False
            row.tab_pinned = True

        sent = False
        if row.notice_owed:
            try:
                await graph.notify(
                    thread,
                    teams_user,
                    meeting.subject,
                    notice_text(meeting.subject, code),
                    tab_deep_link(settings.teams_app_id, thread),
                )
            except httpx.HTTPError as exc:
                log.warning("the lecturer was not told about a meeting: %s", type(exc).__name__)
            else:
                row.notice_owed = False
                sent = True
        await db.commit()
        log.info("C.L.I.P is in a class meeting a lecturer organises")
        return sent

    @staticmethod
    async def _tab_lock(db, thread: str) -> None:  # noqa: ANN001
        """Hold the meeting's tabs for the rest of this transaction. Every path
        that lists and then changes a meeting's tabs takes it, in every worker,
        so no two of them act on the same list at once."""
        await db.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
            {"key": f"teams-meeting-tabs:{thread}"},
        )

    async def _dedupe(self, db, graph: Graph, thread: str, settings: Settings) -> None:  # noqa: ANN001
        assert self.catalog is not None
        try:
            await self._tab_lock(db, thread)
            await graph.dedupe_tabs(thread, self.catalog, settings.teams_app_base_url)
        except (httpx.HTTPError, ValueError) as exc:
            log.info("duplicate C.L.I.P tabs not checked: %s", type(exc).__name__)
        finally:
            # Ends the transaction, which releases the lock.
            await db.rollback()


watch = MeetingWatch()
