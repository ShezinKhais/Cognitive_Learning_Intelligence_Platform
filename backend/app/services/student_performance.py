"""The session's highest and lowest performing students, for its lecturer.

The same rules as the results page (frontend/src/features/sessions/
performance.ts), so the report and the page always list the same students:

* A student's score is the share of their marked answers that were right.
* A student with fewer than MIN_MARKED marked answers is in neither group:
  one lucky or unlucky answer says little.
* Fixed thresholds, not "the top and bottom three": when the whole class did
  well, nobody is listed as needing support just for being last.
* High performers best first; those who need support worst first, more missed
  questions ranking lower on a tie. At most MAX_PER_GROUP in each.

Only staff see this (the report routes are for lecturers and admins), and it
is built from the same per-student breakdown the results page already shows.
"""

from __future__ import annotations

from collections.abc import Iterable

from app.schemas.report import ReportStudentPerformance, StudentPerformanceEntry
from app.schemas.session import StudentBreakdown

MIN_MARKED = 2
HIGH_FROM = 0.8
LOW_BELOW = 0.5
MAX_PER_GROUP = 5


def performance_groups(students: Iterable[StudentBreakdown]) -> ReportStudentPerformance:
    students = list(students)
    placed: list[StudentPerformanceEntry] = []
    too_few = 0
    for student in students:
        if student.marked < MIN_MARKED:
            too_few += 1
            continue
        placed.append(
            StudentPerformanceEntry(
                student_id=student.student_id,
                name=student.name,
                correct=student.correct,
                marked=student.marked,
                missed=student.missed,
                score=student.correct / student.marked,
            )
        )
    high = sorted(
        (e for e in placed if e.score >= HIGH_FROM),
        key=lambda e: (-e.score, e.missed, e.name.casefold()),
    )[:MAX_PER_GROUP]
    low = sorted(
        (e for e in placed if e.score < LOW_BELOW),
        key=lambda e: (e.score, -e.missed, e.name.casefold()),
    )[:MAX_PER_GROUP]
    return ReportStudentPerformance(
        high=high,
        low=low,
        students=len(students),
        too_few=too_few,
        min_marked=MIN_MARKED,
        high_from=HIGH_FROM,
        low_below=LOW_BELOW,
    )
