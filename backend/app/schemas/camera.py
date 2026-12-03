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
    # Nobody shared a camera, or engagement monitoring was off.
    NO_DATA = "no_data"


class CameraMinuteOut(BaseModel):
    """The class average for one minute, shown only when enough students
    shared their camera in it that nobody can be picked out."""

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
    camera_minutes: float = Field(ge=0, description="Minutes of camera readings, all students.")
    face_found_ratio: float | None = Field(
        default=None, ge=0, le=1, description="Share of camera time a face was found."
    )
    gaze_on_screen_ratio: float | None = Field(
        default=None, ge=0, le=1, description="Share of camera time spent looking at the screen."
    )
    verdict: CameraVerdict
    per_minute: list[CameraMinuteOut] = Field(
        default_factory=list,
        description="Oldest first. Minutes with too few cameras are left out.",
    )
