"""Camera results for one session, for its lecturer after the class.

Owner: Cyber 1 (CV evaluation). The live class keeps each student's camera
readings as one row per minute (attention_signal_repository). This turns those
rows into class totals, so a lecturer can see that the camera worked: how many
students shared one, how much of the time it found a face, and how much of the
time students were looking at the screen.

The rules:

* Class totals only. No student is named, and a minute with fewer than
  MIN_STUDENTS_PER_MINUTE cameras is left out of the minute-by-minute line, so
  one person's reading cannot be picked out of it.
* A missing reading is no data, never zero. A student with the camera off is
  "did not share", and does not pull the averages down.
* Every average counts each reading for as long as it lasted.
* The camera is an optional extra in engagement only. Comprehension and marks
  never use it, and nothing here changes that.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime
from typing import Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import attention_signal_repository
from app.repositories.live_event_repository import LiveEventRepository
from app.repositories.session_repository import SessionRepository
from app.schemas.camera import CameraMinuteOut, CameraSummaryOut, CameraVerdict
from app.services.engagement_baseline import FACE_RELIABLE_RATE

# Below this many cameras in a minute, the minute is not shown on its own.
MIN_STUDENTS_PER_MINUTE = 3


class CameraRow(Protocol):
    """The fields of an attention_signal_summary row this reads."""

    student_id: UUID
    window_start: datetime
    window_seconds: float
    gaze_on_screen_ratio: float | None
    face_present_ratio: float | None


def _weighted(pairs: list[tuple[float, float]]) -> float | None:
    seconds = sum(weight for _, weight in pairs)
    if not seconds:
        return None
    return min(1.0, sum(value * weight for value, weight in pairs) / seconds)


def _is_camera(row: CameraRow) -> bool:
    # A row with only a microphone reading says nothing about the camera.
    return row.face_present_ratio is not None or row.gaze_on_screen_ratio is not None


def summarise(
    rows: Iterable[CameraRow], *, students_total: int, monitoring_enabled: bool
) -> CameraSummaryOut:
    camera = [row for row in rows if _is_camera(row)]
    face = [
        (r.face_present_ratio, r.window_seconds) for r in camera if r.face_present_ratio is not None
    ]
    gaze = [
        (r.gaze_on_screen_ratio, r.window_seconds)
        for r in camera
        if r.gaze_on_screen_ratio is not None
    ]
    students = {row.student_id for row in camera}
    face_found = _weighted(face)

    if not camera:
        verdict = CameraVerdict.NO_DATA
    elif face_found is not None and face_found < FACE_RELIABLE_RATE:
        verdict = CameraVerdict.FACE_RARELY_FOUND
    else:
        verdict = CameraVerdict.WORKED

    by_minute: dict[datetime, list[CameraRow]] = defaultdict(list)
    for row in camera:
        by_minute[row.window_start.replace(second=0, microsecond=0)].append(row)
    per_minute = []
    for minute in sorted(by_minute):
        minute_rows = by_minute[minute]
        count = len({row.student_id for row in minute_rows})
        if count < MIN_STUDENTS_PER_MINUTE:
            continue
        per_minute.append(
            CameraMinuteOut(
                minute=minute,
                students=count,
                face_found_ratio=_weighted(
                    [
                        (r.face_present_ratio, r.window_seconds)
                        for r in minute_rows
                        if r.face_present_ratio is not None
                    ]
                ),
                gaze_on_screen_ratio=_weighted(
                    [
                        (r.gaze_on_screen_ratio, r.window_seconds)
                        for r in minute_rows
                        if r.gaze_on_screen_ratio is not None
                    ]
                ),
            )
        )

    return CameraSummaryOut(
        monitoring_enabled=monitoring_enabled,
        # A student who sent a reading was there, even if the count missed them.
        students_total=max(students_total, len(students)),
        students_with_camera=len(students),
        camera_minutes=round(sum(row.window_seconds for row in camera) / 60, 1),
        face_found_ratio=face_found,
        gaze_on_screen_ratio=_weighted(gaze),
        verdict=verdict,
        per_minute=per_minute,
    )


async def build(db: AsyncSession, session_id: UUID) -> CameraSummaryOut:
    """The session's camera results. The caller has checked access."""
    session = await SessionRepository(db).get(session_id)
    monitoring = bool(getattr(session, "ai_engagement_estimates", True))
    counts = await LiveEventRepository(db).dashboard_counts(session_id)
    rows = await attention_signal_repository.list_for_session(db, session_id)
    return summarise(rows, students_total=counts.participants, monitoring_enabled=monitoring)
