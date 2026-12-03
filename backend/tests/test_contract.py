"""Guards on the frozen API contract.

These fail loudly when someone changes the shared interface, which is the point:
five other workstreams build against it.
"""

import importlib.util
from pathlib import Path
from types import ModuleType

from fastapi.testclient import TestClient

BACKEND = Path(__file__).resolve().parent.parent

EXPECTED_PATHS = {
    "/api/v1/teams/transcript-notifications",
    "/api/v1/sessions/{session_id}/discussion/automatic-transcripts",
    "/api/v1/sessions/{session_id}/discussion/automatic-transcripts/drafts/{transcript_id}",
    "/api/v1/sessions/{session_id}/live-transcription",
    "/api/v1/sessions/{session_id}/live-transcription/start",
    "/api/v1/sessions/{session_id}/live-transcription/{capture_id}/stop",
    "/api/v1/sessions/{session_id}/live-transcription/{capture_id}/chunks/{sequence}",
    "/api/v1/sessions/{session_id}/discussion/transcripts",
    "/api/v1/sessions/{session_id}/discussion/transcript-draft",
    "/api/v1/sessions/{session_id}/discussion",
    "/api/v1/sessions/{session_id}/discussion/{note_id}",
    # Phase 7 AI2: additive own-student review adapter; summary contract unchanged.
    "/api/v1/governance/history/{student_id}",
    # Issue #328: private cross-class chatbot history, student only.
    "/api/v1/me/chat-history",
    "/api/v1/me/chat-history/{exchange_id}",
    "/api/v1/me/data",
    "/api/v1/me/deletion-request",
    "/api/v1/student-reviews",
    "/api/v1/student-reviews/{session_id}",
    "/api/v1/student-reviews/{session_id}/missed",
    "/api/v1/student-reviews/{session_id}/missed/{missed_id}/sources",
    "/api/v1/student-reviews/{session_id}/responses/{response_id}/sources",
    "/api/v1/health",
    "/api/v1/ready",
    "/api/v1/auth/login",
    "/api/v1/auth/refresh",
    "/api/v1/auth/teams",
    "/api/v1/auth/logout",
    "/api/v1/auth/me",
    "/api/v1/auth/password",
    "/api/v1/auth/consent",
    "/api/v1/admin/timetable",
    "/api/v1/admin/roster",
    "/api/v1/admin/accounts",
    "/api/v1/admin/accounts/{user_id}",
    "/api/v1/admin/accounts/{user_id}/password",
    "/api/v1/admin/courses",
    "/api/v1/courses/mine",
    "/api/v1/courses/requests",
    "/api/v1/admin/courses/{code}",
    "/api/v1/admin/course-requests/{request_id}/approve",
    "/api/v1/admin/course-requests/{request_id}/decline",
    "/api/v1/courses/{code}/roster",
    "/api/v1/courses/{code}/attendance",
    "/api/v1/courses/{code}/attendance.csv",
    "/api/v1/courses/{code}/students",
    "/api/v1/courses/{code}/students:bulk",
    "/api/v1/courses/{code}/students/{user_id}",
    "/api/v1/courses/{code}/lecturers",
    "/api/v1/engagement-history",
    "/api/v1/sessions/{session_id}/rooms",
    "/api/v1/client-errors",
    "/api/v1/admin/errors",
    "/api/v1/admin/errors/synthetic",
    # Phase 8 General CS: special consideration, asked by a student, decided by an admin.
    "/api/v1/me/consideration",
    "/api/v1/me/consideration/policy",
    "/api/v1/me/engagement-history",
    "/api/v1/me/consideration/withdraw",
    "/api/v1/me/consideration/with-evidence",
    "/api/v1/admin/consideration-requests/{request_id}/evidence",
    "/api/v1/admin/consideration-requests",
    "/api/v1/admin/consideration-requests/{request_id}/approve",
    "/api/v1/admin/consideration-requests/{request_id}/reject",
    "/api/v1/materials",
    "/api/v1/materials/{material_id}",
    "/api/v1/materials/{material_id}/questions",
    "/api/v1/materials/{material_id}/questions/{question_id}",
    "/api/v1/materials/{material_id}/questions/{question_id}:regenerate",
    "/api/v1/materials/{material_id}/questions/{question_id}:reuse",
    "/api/v1/materials/{material_id}/questions:bulk",
    "/api/v1/sessions",
    "/api/v1/sessions/{session_id}",
    "/api/v1/sessions/{session_id}/question-plan",
    "/api/v1/sessions/{session_id}/question-queue",
    "/api/v1/sessions/{session_id}/question-plan/candidates",
    "/api/v1/sessions/{session_id}/questions",
    "/api/v1/sessions/{session_id}/start",
    "/api/v1/sessions/{session_id}/breakdown",
    "/api/v1/sessions/{session_id}/camera",
    "/api/v1/sessions/{session_id}/results.csv",
    "/api/v1/sessions/{session_id}/end",
    "/api/v1/sessions/{session_id}/copy",
    "/api/v1/sessions/{session_id}/attendance",
    # Added in Phase 3 for the pause deliverable. Additive: no existing route
    # or field changed.
    "/api/v1/sessions/{session_id}/pause",
    "/api/v1/sessions/{session_id}/ai-controls",
    "/api/v1/sessions/{session_id}/resume",
    # Added in Phase 4 for the content-readiness gate (AI 1). Additive.
    "/api/v1/sessions/{session_id}/readiness",
    "/api/v1/sessions/{session_id}/questions/{question_id}:deliver",
    "/api/v1/sessions/{session_id}/responses",
    "/api/v1/sessions/{session_id}/engagement",
    "/api/v1/sessions/{session_id}/alerts",
    # Added in Phase 5 so a lecturer can acknowledge an alert (Cyber 1). Additive.
    "/api/v1/sessions/{session_id}/alerts/{alert_id}/acknowledge",
    "/api/v1/sessions/{session_id}/topics",
    "/api/v1/sessions/{session_id}/summary/{student_id}",
    # Added in Phase 4 for Teams meetings, the bot and the mock adapter. Additive.
    "/api/v1/meetings/{meeting_id}",
    "/api/v1/meetings/{meeting_id}/class-suggestion",
    "/api/v1/meetings/{meeting_id}/class",
    "/api/v1/meetings/events",
    "/api/v1/meetings/join-link",
    "/api/v1/meetings/sessions/{session_id}/end-when-lecturer-leaves",
    "/api/v1/meetings/sessions/{session_id}/keep-running",
    "/api/v1/meetings/sessions/{session_id}/updates",
    "/api/v1/teams/messages",
    # Added in Phase 5 for the tutor (General CS). Additive. The reply is a
    # stream of NDJSON events, so it has no response model.
    "/api/v1/sessions/{session_id}/chat",
    # Added in Phase 7 for deletion requests, the audit log and retention (BBIS).
    # Additive. Admin only.
    "/api/v1/governance/deletion-requests",
    "/api/v1/governance/deletion-requests/{request_id}",
    "/api/v1/governance/deletion-requests/{request_id}/approve",
    "/api/v1/governance/deletion-requests/{request_id}/reject",
    "/api/v1/governance/deletion-requests/{request_id}/execute",
    "/api/v1/governance/audit-log",
    "/api/v1/governance/retention/preview",
    "/api/v1/governance/retention/run",
    # Added in Phase 7 for session reports and their PDF (General CS). Additive.
    "/api/v1/sessions/{session_id}/reports",
    "/api/v1/reports/{report_id}",
    "/api/v1/reports/{report_id}/pdf",
}


def _export_contract() -> ModuleType:
    """Load scripts/export_contract.py by path.

    It is a script rather than part of the installed package, so there is no
    module name to import it under.
    """
    path = BACKEND / "scripts" / "export_contract.py"
    spec = importlib.util.spec_from_file_location("export_contract", path)
    assert spec and spec.loader, f"cannot load {path}"
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_openapi_generates(client: TestClient) -> None:
    response = client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    assert response.json()["info"]["version"]


def test_contract_paths_are_unchanged(client: TestClient) -> None:
    """Both directions matter.

    Removing or renaming a path breaks the five workstreams building against
    it. Adding one silently widens a surface six people agreed to freeze, and
    an unreviewed route is how a half-finished handler reaches a branch nobody
    thought to look at. Either change belongs in this list, in the same commit
    that makes it, where a reviewer will see it.
    """
    actual = set(client.get("/api/v1/openapi.json").json()["paths"])
    assert actual == EXPECTED_PATHS, (
        f"removed or renamed: {sorted(EXPECTED_PATHS - actual)}, "
        f"added without updating EXPECTED_PATHS: {sorted(actual - EXPECTED_PATHS)}"
    )


def test_the_committed_contract_matches_the_code() -> None:
    """The generated document is not the one anyone else reads.

    Every other workstream builds against the committed openapi.json and
    events.schema.json, and those files only change when somebody remembers to
    run the export script. Every other test here asks the running app, so a
    stale file is invisible to all of them. CI checks it in a separate step,
    which is exactly why drift on another branch went unnoticed until someone
    looked by hand. Running the same check here means pytest catches it.
    """
    export = _export_contract()
    stale = [
        path.name
        for path, render in export.TARGETS
        if not path.exists() or export._read(path) != render()
    ]
    assert not stale, (
        f"the committed contract is out of date: {', '.join(stale)}. "
        f"Run: python scripts/export_contract.py"
    )


def test_everything_is_versioned(client: TestClient) -> None:
    for path in client.get("/api/v1/openapi.json").json()["paths"]:
        assert path.startswith("/api/v1/"), f"{path} is outside the versioned prefix"


def test_material_contract_exposes_preview_and_warning_data(client: TestClient) -> None:
    schemas = client.get("/api/v1/openapi.json").json()["components"]["schemas"]
    material = schemas["MaterialOut"]["properties"]
    page = schemas["MaterialPageOut"]["properties"]

    assert "warnings" in material
    assert "pages" in material
    assert {
        "page_number",
        "text",
        "word_count",
        "visual_element_count",
        "is_thin",
        "is_visual_heavy",
    } <= set(page)


def test_engagement_and_comprehension_stay_separate(client: TestClient) -> None:
    """The design rests on these being distinct measures. A single schema
    carrying both would be the first step to merging them."""
    schemas = client.get("/api/v1/openapi.json").json()["components"]["schemas"]
    engagement = schemas["EngagementOut"]["properties"]
    assert "score" in engagement
    assert not any("comprehension" in name.lower() for name in engagement)


def test_engagement_reports_confidence_and_available_signals(
    client: TestClient,
) -> None:
    """A low-signal student must be reportable as 'insufficient data' rather
    than 'disengaged', which needs both of these fields."""
    engagement = client.get("/api/v1/openapi.json").json()["components"]["schemas"]["EngagementOut"]
    assert "confidence" in engagement["properties"]
    assert "signals_available" in engagement["properties"]

    schemas = client.get("/api/v1/openapi.json").json()["components"]["schemas"]
    assert "insufficient_data" in schemas["EngagementStatus"]["enum"]


def test_no_event_type_can_carry_raw_media(client: TestClient) -> None:
    """The privacy commitment is architectural: there is deliberately no event
    shape capable of transporting frames, audio or raw transcript bodies.
    REST models expose only bounded identifiers and a boolean status. Lecturer
    audio uses a separate, role-guarded binary route inventoried below; student
    telemetry stays derived-only. Keep these metadata exceptions exact."""
    schemas = client.get("/api/v1/openapi.json").json()["components"]["schemas"]
    banned = ("image", "frame", "audio", "transcript", "recording", "blob")

    for name, schema in schemas.items():
        for field in schema.get("properties", {}):
            if name == "DiscussionOut" and field == "live_transcription_active":
                assert schema["properties"][field]["type"] == "boolean"
                continue
            if (
                name in {"TranscriptDraft", "TranscriptImport", "PrivateTranscriptDraft"}
                and field == "transcript_id"
            ):
                definition = schema["properties"][field]
                assert definition["type"] == "string" and definition["maxLength"] == 2048
                continue
            assert not any(word in field.lower() for word in banned), (
                f"{name}.{field} looks like raw media"
            )


def test_only_the_dedicated_staff_route_accepts_live_wav_chunks(client: TestClient) -> None:
    paths = client.get("/api/v1/openapi.json").json()["paths"]
    audio = [
        path
        for path, operations in paths.items()
        if "audio/wav" in operations.get("post", {}).get("requestBody", {}).get("content", {})
    ]
    assert audio == [
        "/api/v1/sessions/{session_id}/live-transcription/{capture_id}/chunks/{sequence}"
    ]
