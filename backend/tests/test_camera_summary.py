"""Camera results after a session: class totals for the lecturer.

Owner: Cyber 1 (CV evaluation). The rules under test: the totals are read
from the stored per-minute camera rows; no figure built from readings is shown
unless at least MIN_STUDENTS students contributed to it, measure by measure
and minute by minute; each reading counts for as long as its sensor reported,
not for the whole window; "camera worked" needs enough face evidence; a
student with the camera off is "did not share", never a zero; and only the
session's lecturer (or an admin) can see the results, and only once the
session has ended, on the Results page and in the PDF report.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from pypdf import PdfReader
from sqlalchemy import update

from app.auth.store import LECTURER_ID
from app.models.attention_signal_summary import AttentionSignalSummary
from app.models.session import Session
from app.models.student import Student
from app.models.user import User
from app.repositories.attention_signal_repository import summarise as summarise_window
from app.schemas.camera import CameraVerdict
from app.schemas.events import AttentionSignalPayload
from app.schemas.identity import Role
from app.services.camera_summary import MIN_FACE_EVIDENCE_SECONDS, MIN_STUDENTS, summarise
from app.services.report_pdf import render_pdf

from .session_support import add_course, add_lecturer, create_session, sign_in_as
from .test_report_routes import fresh_queue, reports_path, wait_until_finished  # noqa: F401
from .test_reports import a_report

START = datetime(2026, 10, 13, 10, 0, tzinfo=UTC)


@dataclass
class Row:
    student_id: UUID
    window_start: datetime
    gaze_on_screen_ratio: float | None = 0.8
    face_present_ratio: float | None = 1.0
    face_seconds: float | None = 60.0
    gaze_seconds: float | None = 60.0


def minute(n: int) -> datetime:
    return START + timedelta(minutes=n)


def a_class(n: int = MIN_STUDENTS, minutes: int = 3, **fields) -> list[Row]:  # noqa: ANN003
    """n students, each with a reading every minute for `minutes` minutes."""
    students = [uuid4() for _ in range(n)]
    return [Row(s, minute(m), **fields) for s in students for m in range(minutes)]


def camera_of(rows: list[Row], total: int | None = None):  # noqa: ANN201
    students = len({r.student_id for r in rows})
    return summarise(rows, students_total=total or students, monitoring_enabled=True)


# -- the totals ---------------------------------------------------------------


def test_no_rows_means_no_data_not_zero() -> None:
    camera = summarise([], students_total=5, monitoring_enabled=True)

    assert camera.verdict is CameraVerdict.NO_DATA
    assert camera.students_with_camera == 0
    assert camera.students_total == 5
    assert camera.face_found_ratio is None
    assert camera.gaze_on_screen_ratio is None
    assert camera.camera_minutes is None
    assert camera.per_minute == []


def test_a_class_whose_cameras_found_faces_worked() -> None:
    camera = camera_of(a_class(), total=4)

    assert camera.verdict is CameraVerdict.WORKED
    assert (camera.students_with_camera, camera.students_total) == (3, 4)
    assert camera.camera_minutes == 9.0
    assert camera.face_found_ratio == pytest.approx(1.0)
    assert camera.gaze_on_screen_ratio == pytest.approx(0.8)


def test_cameras_that_rarely_find_a_face_are_flagged() -> None:
    camera = camera_of(a_class(face_present_ratio=0.2))

    assert camera.verdict is CameraVerdict.FACE_RARELY_FOUND


def test_a_microphone_only_reading_is_not_a_camera() -> None:
    rows = a_class(
        face_present_ratio=None, gaze_on_screen_ratio=None, face_seconds=None, gaze_seconds=None
    )

    camera = camera_of(rows)

    assert camera.verdict is CameraVerdict.NO_DATA
    assert camera.students_with_camera == 0


def test_nothing_in_the_results_identifies_a_student() -> None:
    rows = a_class(4)

    dumped = camera_of(rows).model_dump_json()

    assert not any(str(r.student_id) in dumped for r in rows)


# Review point 1: one student's readings never stand in for the class.


@pytest.mark.parametrize("students", range(1, MIN_STUDENTS))
def test_too_few_students_show_counts_but_no_figures(students: int) -> None:
    camera = camera_of(a_class(students, minutes=30), total=10)

    assert camera.students_with_camera == students
    assert camera.face_found_ratio is None
    assert camera.gaze_on_screen_ratio is None
    assert camera.camera_minutes is None
    assert camera.per_minute == []
    assert camera.verdict is CameraVerdict.TOO_LITTLE_DATA


# Review point 2: the minimum applies to each measure on its own.


def test_each_measure_needs_its_own_minimum_of_students() -> None:
    rows = a_class()
    # Only one student's camera reported gaze; all three reported faces.
    for row in rows:
        if row.student_id != rows[0].student_id:
            row.gaze_on_screen_ratio, row.gaze_seconds = None, None

    camera = camera_of(rows)

    assert camera.face_found_ratio == pytest.approx(1.0)
    assert camera.gaze_on_screen_ratio is None
    assert all(m.gaze_on_screen_ratio is None for m in camera.per_minute)
    assert all(m.face_found_ratio is not None for m in camera.per_minute)


def test_a_minute_shows_only_the_measures_enough_students_gave() -> None:
    students = [uuid4() for _ in range(MIN_STUDENTS)]
    rows = [Row(s, minute(0)) for s in students]
    # Next minute: three cameras, but only one found a gaze reading.
    rows += [Row(students[0], minute(1))]
    rows += [Row(s, minute(1), gaze_on_screen_ratio=None, gaze_seconds=None) for s in students[1:]]
    # The minute after: only one camera at all.
    rows.append(Row(students[0], minute(2), gaze_on_screen_ratio=0.1))

    camera = camera_of(rows)

    by_minute = {m.minute: m for m in camera.per_minute}
    assert set(by_minute) == {minute(0), minute(1)}
    assert by_minute[minute(1)].face_found_ratio is not None
    assert by_minute[minute(1)].gaze_on_screen_ratio is None


def test_readings_within_one_minute_share_a_point() -> None:
    rows = [Row(uuid4(), minute(0) + timedelta(seconds=10 * i)) for i in range(MIN_STUDENTS)]

    assert len(camera_of(rows).per_minute) == 1


# Review point 3: each reading counts for as long as its sensor reported.


def test_each_reading_counts_for_as_long_as_its_sensor_reported() -> None:
    rows = a_class(minutes=10)
    # One student's camera found a face for only 10 seconds of each minute,
    # and found no face in that time. The window was still 60 seconds long.
    for row in rows:
        if row.student_id == rows[0].student_id:
            row.face_present_ratio, row.face_seconds = 0.0, 10.0

    camera = camera_of(rows)

    # 2 students x 600s at 1.0, 1 student x 100s at 0.0.
    assert camera.face_found_ratio == pytest.approx(1200 / 1300)


def test_camera_minutes_come_from_sensor_time_not_window_time() -> None:
    rows = a_class(minutes=10, face_seconds=30.0, gaze_seconds=20.0)

    # 3 students x 10 windows x 30s (the longer of the two sensors).
    assert camera_of(rows).camera_minutes == 15.0


def test_the_stored_window_keeps_each_sensors_own_seconds() -> None:
    window = summarise_window(
        [
            AttentionSignalPayload(window_seconds=5.0, face_present=True, gaze_on_screen_ratio=0.5),
            AttentionSignalPayload(window_seconds=5.0, speaking=True),
            AttentionSignalPayload(window_seconds=5.0, face_present=False),
        ]
    )

    assert window.window_seconds == 15.0
    assert window.face_seconds == 10.0
    assert window.gaze_seconds == 5.0


def test_rows_without_sensor_seconds_are_left_out() -> None:
    # Stored before sensor durations were kept: they cannot be weighted honestly.
    rows = a_class(face_seconds=None, gaze_seconds=None)

    camera = camera_of(rows)

    assert camera.verdict is CameraVerdict.NO_DATA
    assert camera.students_with_camera == 0


# Review point 4: "camera worked" needs enough face evidence.


def test_camera_worked_needs_enough_seconds_of_face_readings() -> None:
    # Three students, faces always found, but only a few seconds each.
    seconds = MIN_FACE_EVIDENCE_SECONDS / MIN_STUDENTS / 2
    rows = a_class(minutes=1, face_seconds=seconds, gaze_seconds=seconds)

    camera = camera_of(rows)

    assert camera.face_found_ratio == pytest.approx(1.0)
    assert camera.verdict is CameraVerdict.TOO_LITTLE_DATA


def test_camera_worked_needs_face_readings_not_just_gaze() -> None:
    rows = a_class(minutes=30, face_present_ratio=None, face_seconds=None)

    camera = camera_of(rows)

    assert camera.gaze_on_screen_ratio == pytest.approx(0.8)
    assert camera.verdict is CameraVerdict.TOO_LITTLE_DATA


def test_just_enough_face_evidence_is_enough() -> None:
    seconds = MIN_FACE_EVIDENCE_SECONDS / MIN_STUDENTS
    rows = a_class(minutes=1, face_seconds=seconds, gaze_seconds=seconds)

    assert camera_of(rows).verdict is CameraVerdict.WORKED


# -- the PDF ------------------------------------------------------------------


def pdf_text(report) -> str:  # noqa: ANN001
    pages = PdfReader(io.BytesIO(render_pdf(report))).pages
    # Lines wrap wherever the page runs out, so compare the words, not the lines.
    return " ".join(" ".join(page.extract_text() for page in pages).split())


def test_the_pdf_shows_the_camera_results() -> None:
    text = pdf_text(a_report(camera=camera_of(a_class(), total=5)))

    assert "Camera results" in text
    assert "Camera worked." in text
    assert "3 of 5 students" in text
    assert "at least 3 students" in text
    assert "never affects comprehension" in text


def test_the_pdf_hides_figures_from_too_few_students() -> None:
    text = pdf_text(a_report(camera=camera_of(a_class(1, minutes=30), total=5)))

    assert "1 of 5 students" in text
    assert "Too little camera data" in text
    assert "100%" not in text
    assert "not shown" in text


def test_the_pdf_says_when_monitoring_was_off() -> None:
    camera = summarise([], students_total=5, monitoring_enabled=False)

    assert "engagement monitoring was off" in pdf_text(a_report(camera=camera))


def test_a_report_of_a_running_session_says_camera_results_come_later() -> None:
    assert "shown once the session has ended" in pdf_text(a_report())


# -- through the routes, against the database ---------------------------------


async def add_camera_rows(db, course, session_id: UUID, readings: list[list[float | None]]) -> None:  # noqa: ANN001
    """One student per list in readings, one row a minute, each a face ratio."""
    _, factory, created = db
    async with factory() as seed:
        for faces in readings:
            user = User(name="Camera Student", role="student", email=f"{uuid4().hex}@t.test")
            seed.add(user)
            await seed.flush()
            created["user"].append(user.user_id)
            student = Student(
                user_id=user.user_id,
                course_id=course.id,
                consent_status="granted",
                enrolled_at=datetime.now(UTC).date(),
            )
            seed.add(student)
            await seed.flush()
            for n, face in enumerate(faces):
                seed.add(
                    AttentionSignalSummary(
                        session_id=session_id,
                        student_id=student.student_id,
                        window_start=minute(n),
                        window_seconds=60.0,
                        sample_count=12,
                        gaze_on_screen_ratio=None if face is None else 0.5,
                        face_present_ratio=face,
                        speaking_ratio=0.0,
                        face_seconds=None if face is None else 60.0,
                        gaze_seconds=None if face is None else 60.0,
                    )
                )
        await seed.commit()


async def set_status(db, session_id: str, status: str) -> None:  # noqa: ANN001
    _, factory, _ = db
    async with factory() as change:
        await change.execute(
            update(Session).where(Session.session_id == UUID(session_id)).values(status=status)
        )
        await change.commit()


def camera_path(session_id: str) -> str:
    return f"/api/v1/sessions/{session_id}/camera"


async def an_ended_session_with_cameras(db, app, faces):  # noqa: ANN001, ANN201
    client, factory, created = db
    course = await add_course(factory, created)
    sign_in_as(app, LECTURER_ID, Role.LECTURER)
    session = create_session(client, course)
    await add_camera_rows(db, course, UUID(session["id"]), faces)
    await set_status(db, session["id"], "ended")
    return session


async def test_the_lecturer_sees_the_class_camera_totals(db, app) -> None:
    client, _, _ = db
    session = await an_ended_session_with_cameras(db, app, [[1.0, 1.0], [1.0, 0.0], [1.0, 1.0]])

    response = client.get(camera_path(session["id"]))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["verdict"] == "worked"
    assert body["students_with_camera"] == 3
    assert body["camera_minutes"] == 6.0
    assert body["face_found_ratio"] == pytest.approx(5 / 6)
    assert [m["students"] for m in body["per_minute"]] == [3, 3]


async def test_the_report_carries_the_same_camera_totals(db, app) -> None:
    client, _, _ = db
    session = await an_ended_session_with_cameras(db, app, [[1.0], [0.0], [1.0]])

    report_id = client.post(reports_path(session["id"])).json()["report_id"]
    done = wait_until_finished(client, report_id)

    assert done["status"] == "ready", done
    assert done["report"]["camera"] == client.get(camera_path(session["id"])).json()


# Review point 6: camera results are for after the class.


@pytest.mark.parametrize("status", ["prepared", "active", "ending"])
async def test_camera_results_wait_until_the_session_has_ended(db, app, status: str) -> None:
    client, factory, created = db
    course = await add_course(factory, created)
    sign_in_as(app, LECTURER_ID, Role.LECTURER)
    session = create_session(client, course)
    await add_camera_rows(db, course, UUID(session["id"]), [[1.0], [1.0], [1.0]])
    await set_status(db, session["id"], status)

    response = client.get(camera_path(session["id"]))
    report_id = client.post(reports_path(session["id"])).json()["report_id"]
    done = wait_until_finished(client, report_id)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    assert done["status"] == "ready", done
    assert done["report"]["camera"] is None


async def test_another_lecturer_and_a_student_cannot_see_the_camera_results(db, app) -> None:
    client, factory, created = db
    session = await an_ended_session_with_cameras(db, app, [[1.0], [1.0], [1.0]])

    sign_in_as(app, await add_lecturer(factory, created), Role.LECTURER)
    assert client.get(camera_path(session["id"])).status_code == 404
    sign_in_as(app, uuid4(), Role.STUDENT)
    assert client.get(camera_path(session["id"])).status_code == 403
