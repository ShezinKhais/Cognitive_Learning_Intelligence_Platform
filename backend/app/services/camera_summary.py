"""Camera results for one session, for its lecturer after the class.

Owner: Cyber 1 (CV evaluation). The live class keeps each student's camera
readings as one row per minute (attention_signal_repository). This turns those
rows into class totals, so a lecturer can see that the camera worked: how many
students shared one, how much of the time it found a face, and how much of the
time students were looking at the screen.

The rules:

* After the class only. While a session is running its camera results are not
  served (ConflictError), and a report built then leaves them out.
* Class totals only, and never one person's numbers. Every figure that is
  built from readings, totals and each minute alike, is shown only when at
  least MIN_STUDENTS students contributed to that figure. The rule is applied
  to each measure on its own: a minute with three cameras but only one face
  reading shows no face figure for that minute. Below the minimum the figure
  is None. Only counts (how many students shared a camera) are always shown.
* A missing reading is no data, never zero. A student with the camera off is
  "did not share", and does not pull the averages down.
* Each reading counts for as long as its sensor actually reported
  (face_seconds, gaze_seconds), not for the whole window. Rows stored before
  those durations were kept cannot be weighted honestly and are left out.
* "Camera worked" needs evidence: faces looked for, across at least
  MIN_STUDENTS students, for at least MIN_FACE_EVIDENCE_SECONDS in all, and
  found at least FACE_RELIABLE_RATE of that time. Less than that is "too little
  data", not a pass.
* The camera is an optional extra in engagement only. Comprehension and marks
  never use it, and nothing here changes that.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import datetime
from typing import Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError
from app.repositories import attention_signal_repository
from app.repositories.live_event_repository import LiveEventRepository
from app.repositories.session_repository import SessionRepository
from app.schemas.camera import CameraMinuteOut, CameraSummaryOut, CameraVerdict
from app.schemas.session import SessionStatus
from app.services.engagement_baseline import FACE_RELIABLE_RATE

# The fewest students behind any figure built from readings.
MIN_STUDENTS = 3
# The fewest seconds of face readings, all students together, behind a verdict
# that says whether the camera worked.
MIN_FACE_EVIDENCE_SECONDS = 300.0
# Sessions whose camera results may be shown.
FINISHED = frozenset({SessionStatus.ENDED.value, SessionStatus.CANCELLED.value})


class CameraRow(Protocol):
    """The fields of an attention_signal_summary row this reads."""

    student_id: UUID
    window_start: datetime
    gaze_on_screen_ratio: float | None
    face_present_ratio: float | None
    face_seconds: float | None
    gaze_seconds: float | None


def _face(row: CameraRow) -> tuple[float, float] | None:
    if row.face_present_ratio is None or not row.face_seconds:
        return None
    return row.face_present_ratio, row.face_seconds


def _gaze(row: CameraRow) -> tuple[float, float] | None:
    if row.gaze_on_screen_ratio is None or not row.gaze_seconds:
        return None
    return row.gaze_on_screen_ratio, row.gaze_seconds


def _measure(rows: Sequence[CameraRow], read) -> tuple[float | None, float, int]:  # noqa: ANN001
    """The time-weighted mean of one measure, its seconds, and how many
    students it came from. The mean is None below MIN_STUDENTS students."""
    readings = [(row.student_id, reading) for row in rows if (reading := read(row)) is not None]
    students = len({student for student, _ in readings})
    seconds = sum(weight for _, (_, weight) in readings)
    if students < MIN_STUDENTS or not seconds:
        return None, seconds, students
    mean = sum(value * weight for _, (value, weight) in readings) / seconds
    return min(1.0, mean), seconds, students


def _camera_seconds(row: CameraRow) -> float:
    # Face and gaze come from the same camera frames, so the longer of the two
    # is how long the camera reported in this window.
    return max(row.face_seconds or 0.0, row.gaze_seconds or 0.0)


def summarise(
    rows: Iterable[CameraRow], *, students_total: int, monitoring_enabled: bool
) -> CameraSummaryOut:
    camera = [row for row in rows if _face(row) is not None or _gaze(row) is not None]
    students = {row.student_id for row in camera}
    face_found, face_seconds, face_students = _measure(camera, _face)
    gaze, _, _ = _measure(camera, _gaze)

    if not camera:
        verdict = CameraVerdict.NO_DATA
    elif face_found is None or face_seconds < MIN_FACE_EVIDENCE_SECONDS:
        verdict = CameraVerdict.TOO_LITTLE_DATA
    elif face_found < FACE_RELIABLE_RATE:
        verdict = CameraVerdict.FACE_RARELY_FOUND
    else:
        verdict = CameraVerdict.WORKED

    by_minute: dict[datetime, list[CameraRow]] = defaultdict(list)
    for row in camera:
        by_minute[row.window_start.replace(second=0, microsecond=0)].append(row)
    per_minute = []
    for minute in sorted(by_minute):
        minute_rows = by_minute[minute]
        minute_face, _, _ = _measure(minute_rows, _face)
        minute_gaze, _, _ = _measure(minute_rows, _gaze)
        if minute_face is None and minute_gaze is None:
            continue
        per_minute.append(
            CameraMinuteOut(
                minute=minute,
                students=len({row.student_id for row in minute_rows}),
                face_found_ratio=minute_face,
                gaze_on_screen_ratio=minute_gaze,
            )
        )

    enough = len(students) >= MIN_STUDENTS
    return CameraSummaryOut(
        monitoring_enabled=monitoring_enabled,
        # A student who sent a reading was there, even if the count missed them.
        students_total=max(students_total, len(students)),
        students_with_camera=len(students),
        min_students=MIN_STUDENTS,
        camera_minutes=round(sum(_camera_seconds(r) for r in camera) / 60, 1) if enough else None,
        face_found_ratio=face_found,
        gaze_on_screen_ratio=gaze,
        verdict=verdict,
        per_minute=per_minute,
    )


async def build(db: AsyncSession, session_id: UUID) -> CameraSummaryOut:
    """The session's camera results, once it has finished. The caller has
    checked access."""
    session = await SessionRepository(db).get(session_id)
    if session is None or session.status not in FINISHED:
        raise ConflictError(
            "Camera results are shown once the session has ended.",
            {"session_id": str(session_id)},
        )
    counts = await LiveEventRepository(db).dashboard_counts(session_id)
    rows = await attention_signal_repository.list_for_session(db, session_id)
    return summarise(
        rows,
        students_total=counts.participants,
        monitoring_enabled=bool(session.ai_engagement_estimates),
    )


async def build_if_finished(db: AsyncSession, session_id: UUID) -> CameraSummaryOut | None:
    """For a report: the camera results, or None while the session runs."""
    session = await SessionRepository(db).get(session_id)
    if session is None or session.status not in FINISHED:
        return None
    return await build(db, session_id)
