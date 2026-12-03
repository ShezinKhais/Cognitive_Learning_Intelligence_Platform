"""Camera results after a session: class totals for the lecturer.

Owner: Cyber 1 (CV evaluation). The rules under test: the totals are read
from the stored per-minute camera rows; a student with the camera off is "did
not share", never a zero; each reading counts for as long as it lasted; a
minute with too few cameras is left out so nobody can be picked out; and only
the session's lecturer (or an admin) can see the results, on the Results page
and in the PDF report.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from pypdf import PdfReader

from app.auth.store import LECTURER_ID
from app.models.attention_signal_summary import AttentionSignalSummary
from app.models.student import Student
from app.models.user import User
from app.schemas.camera import CameraVerdict
from app.schemas.identity import Role
from app.services.camera_summary import MIN_STUDENTS_PER_MINUTE, summarise
from app.services.report_pdf import render_pdf

from .session_support import add_course, add_lecturer, create_session, sign_in_as
from .test_report_routes import fresh_queue, reports_path, wait_until_finished  # noqa: F401
from .test_reports import a_report

START = datetime(2026, 10, 13, 10, 0, tzinfo=UTC)


@dataclass
class Row:
    student_id: UUID
    window_start: datetime
    window_seconds: float = 60.0
    gaze_on_screen_ratio: float | None = 0.8
    face_present_ratio: float | None = 1.0


def minute(n: int) -> datetime:
    return START + timedelta(minutes=n)


# -- the totals ---------------------------------------------------------------


def test_no_rows_means_no_data_not_zero() -> None:
    camera = summarise([], students_total=5, monitoring_enabled=True)

    assert camera.verdict is CameraVerdict.NO_DATA
    assert camera.students_with_camera == 0
    assert camera.students_total == 5
    assert camera.face_found_ratio is None
    assert camera.gaze_on_screen_ratio is None
    assert camera.per_minute == []


def test_a_class_whose_cameras_found_faces_worked() -> None:
    a, b = uuid4(), uuid4()
    rows = [Row(a, minute(0)), Row(a, minute(1)), Row(b, minute(0), gaze_on_screen_ratio=0.6)]

    camera = summarise(rows, students_total=4, monitoring_enabled=True)

    assert camera.verdict is CameraVerdict.WORKED
    assert (camera.students_with_camera, camera.students_total) == (2, 4)
    assert camera.camera_minutes == 3.0
    assert camera.face_found_ratio == pytest.approx(1.0)
    assert camera.gaze_on_screen_ratio == pytest.approx((0.8 + 0.8 + 0.6) / 3)


def test_each_reading_counts_for_as_long_as_it_lasted() -> None:
    a, b = uuid4(), uuid4()
    rows = [
        Row(a, minute(0), window_seconds=60, face_present_ratio=1.0, gaze_on_screen_ratio=1.0),
        Row(b, minute(0), window_seconds=20, face_present_ratio=0.0, gaze_on_screen_ratio=0.0),
    ]

    camera = summarise(rows, students_total=2, monitoring_enabled=True)

    assert camera.face_found_ratio == pytest.approx(0.75)
    assert camera.gaze_on_screen_ratio == pytest.approx(0.75)


def test_cameras_that_rarely_find_a_face_are_flagged() -> None:
    a = uuid4()
    rows = [Row(a, minute(n), face_present_ratio=0.2) for n in range(3)]

    camera = summarise(rows, students_total=1, monitoring_enabled=True)

    assert camera.verdict is CameraVerdict.FACE_RARELY_FOUND


def test_a_microphone_only_reading_is_not_a_camera() -> None:
    rows = [Row(uuid4(), minute(0), face_present_ratio=None, gaze_on_screen_ratio=None)]

    camera = summarise(rows, students_total=1, monitoring_enabled=True)

    assert camera.verdict is CameraVerdict.NO_DATA
    assert camera.students_with_camera == 0
    assert camera.camera_minutes == 0


def test_a_minute_with_too_few_cameras_is_left_out() -> None:
    students = [uuid4() for _ in range(MIN_STUDENTS_PER_MINUTE)]
    rows = [Row(s, minute(0)) for s in students]
    # Only one student in the next minute: shown in the totals, not on its own.
    rows.append(Row(students[0], minute(1), gaze_on_screen_ratio=0.1))

    camera = summarise(rows, students_total=len(students), monitoring_enabled=True)

    assert [m.minute for m in camera.per_minute] == [minute(0)]
    assert camera.per_minute[0].students == MIN_STUDENTS_PER_MINUTE
    assert camera.per_minute[0].gaze_on_screen_ratio == pytest.approx(0.8)
    assert camera.camera_minutes == MIN_STUDENTS_PER_MINUTE + 1


def test_readings_within_one_minute_share_a_point() -> None:
    students = [uuid4() for _ in range(3)]
    rows = [Row(s, minute(0) + timedelta(seconds=10 * i)) for i, s in enumerate(students)]

    camera = summarise(rows, students_total=3, monitoring_enabled=True)

    assert len(camera.per_minute) == 1


def test_nothing_in_the_results_identifies_a_student() -> None:
    students = [uuid4() for _ in range(4)]
    rows = [Row(s, minute(0)) for s in students]

    dumped = summarise(rows, students_total=4, monitoring_enabled=True).model_dump_json()

    assert not any(str(s) in dumped for s in students)


# -- the PDF ------------------------------------------------------------------


def pdf_text(report) -> str:  # noqa: ANN001
    pages = PdfReader(io.BytesIO(render_pdf(report))).pages
    # Lines wrap wherever the page runs out, so compare the words, not the lines.
    return " ".join(" ".join(page.extract_text() for page in pages).split())


def test_the_pdf_shows_the_camera_results() -> None:
    students = [uuid4() for _ in range(3)]
    camera = summarise(
        [Row(s, minute(0)) for s in students], students_total=5, monitoring_enabled=True
    )

    text = pdf_text(a_report(camera=camera))

    assert "Camera results" in text
    assert "Camera worked." in text
    assert "3 of 5 students" in text
    assert "never affects comprehension" in text


def test_the_pdf_says_when_monitoring_was_off() -> None:
    camera = summarise([], students_total=5, monitoring_enabled=False)

    assert "engagement monitoring was off" in pdf_text(a_report(camera=camera))


def test_an_older_report_without_camera_results_still_renders() -> None:
    assert "Camera results were not available" in pdf_text(a_report())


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
                    )
                )
        await seed.commit()


def camera_path(session_id: str) -> str:
    return f"/api/v1/sessions/{session_id}/camera"


async def test_the_lecturer_sees_the_class_camera_totals(db, app) -> None:
    client, factory, created = db
    course = await add_course(factory, created)
    sign_in_as(app, LECTURER_ID, Role.LECTURER)
    session = create_session(client, course)
    await add_camera_rows(db, course, UUID(session["id"]), [[1.0, 1.0], [1.0, 0.0], [1.0, 1.0]])

    response = client.get(camera_path(session["id"]))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["verdict"] == "worked"
    assert body["students_with_camera"] == 3
    assert body["camera_minutes"] == 6.0
    assert body["face_found_ratio"] == pytest.approx(5 / 6)
    assert [m["students"] for m in body["per_minute"]] == [3, 3]


async def test_the_report_carries_the_same_camera_totals(db, app) -> None:
    client, factory, created = db
    course = await add_course(factory, created)
    sign_in_as(app, LECTURER_ID, Role.LECTURER)
    session = create_session(client, course)
    await add_camera_rows(db, course, UUID(session["id"]), [[1.0], [0.0]])

    report_id = client.post(reports_path(session["id"])).json()["report_id"]
    done = wait_until_finished(client, report_id)

    assert done["status"] == "ready", done
    assert done["report"]["camera"] == client.get(camera_path(session["id"])).json()


async def test_another_lecturer_and_a_student_cannot_see_the_camera_results(db, app) -> None:
    client, factory, created = db
    course = await add_course(factory, created)
    sign_in_as(app, LECTURER_ID, Role.LECTURER)
    session = create_session(client, course)

    sign_in_as(app, await add_lecturer(factory, created), Role.LECTURER)
    assert client.get(camera_path(session["id"])).status_code == 404
    sign_in_as(app, uuid4(), Role.STUDENT)
    assert client.get(camera_path(session["id"])).status_code == 403
