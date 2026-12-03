"""What the camera recorded in one session, as class totals for its lecturer.

Owner: Cyber 1 (CV evaluation). Read from the per-minute attention summaries
the live session stored. Nothing here names or identifies a student: it says
whether the camera worked for the class, not what any one person did.
"""

from __future__ import annotations

from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field


class CameraVerdict(StrEnum):
    # Students shared their camera and it could usually see a face.
    WORKED = "worked"
    # Cameras were on, but rarely found a face: lighting or placement.
    FACE_RARELY_FOUND = "face_rarely_found"
    # Cameras were shared, but too few students or too few seconds of face
    # readings to say whether it worked.
    TOO_LITTLE_DATA = "too_little_data"
    # Nobody shared a camera, or engagement monitoring was off.
    NO_DATA = "no_data"


class CameraMinuteOut(BaseModel):
    """The class average for one minute. Each figure is None unless at least
    min_students students contributed to that figure in that minute."""

    minute: datetime
    students: int = Field(ge=0)
    face_found_ratio: float | None = Field(default=None, ge=0, le=1)
    gaze_on_screen_ratio: float | None = Field(default=None, ge=0, le=1)


class CameraSummaryOut(BaseModel):
    monitoring_enabled: bool = Field(
        description="Whether engagement monitoring was on for the session."
    )
    students_total: int = Field(ge=0, description="Students who joined at least once.")
    students_with_camera: int = Field(ge=0, description="Students who shared a camera reading.")
    min_students: int = Field(
        ge=1, description="The fewest students behind any figure built from readings."
    )
    camera_minutes: float | None = Field(
        default=None,
        ge=0,
        description="Minutes of camera readings, all students. None below min_students.",
    )
    face_found_ratio: float | None = Field(
        default=None,
        ge=0,
        le=1,
        description="Share of face-reading time a face was found. None below min_students.",
    )
    gaze_on_screen_ratio: float | None = Field(
        default=None,
        ge=0,
        le=1,
        description="Share of gaze-reading time spent on the screen. None below min_students.",
    )
    verdict: CameraVerdict
    per_minute: list[CameraMinuteOut] = Field(
        default_factory=list,
        description="Oldest first. A minute with no figure to show is left out.",
    )
