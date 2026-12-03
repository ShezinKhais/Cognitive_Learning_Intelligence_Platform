"""A session report as a PDF the lecturer can download or file.

Owner: General CS, Phase 7 (#65). Pure and synchronous: it is given a finished
SessionReport and returns bytes, so the report queue runs it in a thread and a
live class on the same event loop never waits on it.

Everything shown comes from the report, and every piece of text in it (titles,
topics, alert wording) is escaped before it reaches reportlab's markup, so a
topic that looks like markup is printed as written.

Built-in fonts only, so nothing has to be shipped with the app. They cover
Latin-script text; a character they lack, as in a topic written in another
script, is drawn as a box.
"""

from __future__ import annotations

import io
from datetime import UTC, datetime
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.schemas.camera import CameraVerdict
from app.schemas.report import SessionReport

_MARGIN = 18 * mm
# What a table may span: the page less its margins.
_WIDTH = A4[0] - 2 * _MARGIN
_STYLES = getSampleStyleSheet()
_CELL = ParagraphStyle("cell", parent=_STYLES["BodyText"], fontSize=9, leading=11)
_GRID = TableStyle(
    [
        ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8eef5")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]
)


def render_pdf(report: SessionReport) -> bytes:
    buffer = io.BytesIO()
    document = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        title=f"Session report: {report.title}",
        author="C.L.I.P",
        leftMargin=_MARGIN,
        rightMargin=_MARGIN,
    )
    document.build(
        [
            _text(f"{report.course_code}: {report.title}", "Title"),
            _text(
                f"Status: {report.status.value}. Started {_when(report.starts_at)}, "
                f"ended {_when(report.ended_at)}. Report generated {_when(report.generated_at)}."
            ),
            Spacer(1, 4 * mm),
            _text("Participation", "Heading2"),
            _table(
                ["Students", "Questions", "Answers", "Missed", "Attention prompts"],
                (0.2, 0.2, 0.2, 0.2, 0.2),
                [
                    [
                        report.participation.students,
                        report.participation.questions_delivered,
                        report.participation.answers,
                        report.participation.missed_answers,
                        report.participation.attention_prompts,
                    ]
                ],
            ),
            _text("Topics, hardest first", "Heading2"),
            *_topics(report),
            _text("Highest and lowest performing students", "Heading2"),
            *_students(report),
            _text("Alerts raised", "Heading2"),
            *_alerts(report),
            _text("Camera results", "Heading2"),
            *_camera(report),
            Spacer(1, 6 * mm),
            _text(
                "Comprehension and engagement are reported separately and never combined. "
                "AI-assisted figures are estimates to prompt a look, not judgements about a "
                "student.",
                "Italic",
            ),
        ]
    )
    return buffer.getvalue()


def _topics(report: SessionReport) -> list:
    if not report.topics:
        return [_text("No answers were marked in this session.")]
    return [
        _table(
            [
                "Topic",
                "Level",
                "Score",
                "Answers",
                "Mastered",
                "Partial",
                "Struggling",
                "Uncertain",
            ],
            (0.23, 0.15, 0.09, 0.10, 0.11, 0.10, 0.11, 0.11),
            [
                [
                    t.topic,
                    t.level.value if t.level else "Small sample",
                    f"{t.score:.2f}" if t.score is not None else "—",
                    t.answers,
                    t.mastered,
                    t.partial,
                    t.struggling,
                    t.uncertain,
                ]
                for t in report.topics
            ],
        )
    ]


def _student_rows(entries: list) -> list[list[object]]:
    return [
        [
            e.name,
            f"{e.correct} of {e.marked} ({round(e.score * 100)}%)",
            e.missed,
        ]
        for e in entries
    ]


def _students(report: SessionReport) -> list:
    groups = report.students
    if groups is None:
        return [_text("Student results were not available for this report.")]
    if not groups.students:
        return [_text("No student answered in this session.")]
    header = ["Student", "Right", "Missed"]
    shares = (0.5, 0.3, 0.2)
    parts: list = [_text("High performing", "Heading4")]
    parts.append(
        _table(header, shares, _student_rows(groups.high))
        if groups.high
        else _text(f"No student got {round(groups.high_from * 100)}% or more right.")
    )
    parts.append(_text("May need support", "Heading4"))
    parts.append(
        _table(header, shares, _student_rows(groups.low))
        if groups.low
        else _text(f"No student got less than {round(groups.low_below * 100)}% right.")
    )
    if groups.too_few:
        one = groups.too_few == 1
        who, verb = ("student had", "is") if one else ("students had", "are")
        parts.append(
            _text(
                f"{groups.too_few} {who} fewer than {groups.min_marked} marked answers, "
                f"so {verb} not placed in either group."
            )
        )
    parts.append(
        _text(
            "From marked answers only, never from engagement or the camera. A prompt to "
            "check in with a student, not a grade.",
            "Italic",
        )
    )
    return parts


def _alerts(report: SessionReport) -> list:
    if not report.alerts:
        return [_text("No alerts were raised in this session.")]
    return [
        _table(
            ["Raised", "Alert", "Why", "Suggested", "Status"],
            (0.15, 0.25, 0.25, 0.23, 0.12),
            [
                [
                    _when(a.raised_at),
                    a.message,
                    a.reason,
                    a.recommendation,
                    a.status,
                ]
                for a in report.alerts
            ],
        )
    ]


_VERDICT = {
    CameraVerdict.WORKED: "Camera worked.",
    CameraVerdict.FACE_RARELY_FOUND: (
        "Cameras were on, but rarely found a face. Lighting or camera placement may need a look."
    ),
    CameraVerdict.TOO_LITTLE_DATA: (
        "Too little camera data to say whether the camera worked: too few students shared one, "
        "or faces were looked for too briefly."
    ),
    CameraVerdict.NO_DATA: "No camera data this session.",
}


def _percent(ratio: float | None) -> str:
    return "not shown" if ratio is None else f"{round(ratio * 100)}%"


def _camera(report: SessionReport) -> list:
    camera = report.camera
    if camera is None:
        return [_text("Camera results are shown once the session has ended.")]
    verdict = _VERDICT[camera.verdict]
    if camera.verdict is CameraVerdict.NO_DATA and not camera.monitoring_enabled:
        verdict = "No camera data: engagement monitoring was off for this session."
    parts: list = [
        _text(verdict),
        _table(
            ["Shared camera", "Minutes of camera data", "Face found", "Looking at screen"],
            (0.25, 0.25, 0.25, 0.25),
            [
                [
                    f"{camera.students_with_camera} of {camera.students_total} students",
                    "not shown" if camera.camera_minutes is None else f"{camera.camera_minutes:g}",
                    _percent(camera.face_found_ratio),
                    _percent(camera.gaze_on_screen_ratio),
                ]
            ],
        ),
    ]
    if camera.per_minute:
        parts += [
            Spacer(1, 2 * mm),
            _table(
                ["Minute", "Cameras", "Face found", "Looking at screen"],
                (0.25, 0.25, 0.25, 0.25),
                [
                    [
                        _when(m.minute),
                        m.students,
                        _percent(m.face_found_ratio),
                        _percent(m.gaze_on_screen_ratio),
                    ]
                    for m in camera.per_minute
                ],
            ),
        ]
    parts.append(
        _text(
            f"Class totals only; no student is named. A figure is shown only when at least "
            f"{camera.min_students} students contributed to it. The camera is an optional extra "
            "in engagement estimates. It never affects comprehension or marks.",
            "Italic",
        )
    )
    return parts


def _text(text: str, style: str = "BodyText") -> Paragraph:
    return Paragraph(escape(text), _STYLES[style])


def _table(header: list[str], shares: tuple[float, ...], rows: list[list[object]]) -> Table:
    """A table across the page, each column given its share of the width.
    Cells wrap, so a long alert or topic grows its row, not the page."""
    cells = [[Paragraph(escape(str(value)), _CELL) for value in row] for row in [header, *rows]]
    widths = [_WIDTH * share for share in shares]
    table = Table(cells, colWidths=widths, repeatRows=1, hAlign="LEFT")
    table.setStyle(_GRID)
    return table


def _when(moment: datetime | None) -> str:
    return moment.astimezone(UTC).strftime("%d %b %Y %H:%M UTC") if moment else "not recorded"
