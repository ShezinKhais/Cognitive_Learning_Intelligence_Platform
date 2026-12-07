# C.L.I.P - Cognitive Learning Intelligence Platform

## Project Overview

C.L.I.P is an AI engagement assistant for live online university classes, delivered as a
Microsoft Teams app. It was built as the CSIT321 Capstone Project by Team 4 at the
University of Wollongong in Dubai, supervised by Dr. Farhad Oroumchian.

In an online lecture a student can join, switch their camera off and disengage without
anyone noticing until an assessment weeks later. Existing classroom tools (Slido,
ClassPoint, Mentimeter, Nearpod) are triggered by the lecturer and measure participation
rather than understanding. C.L.I.P runs continuously in the background of the class:

- Before the class, it turns the lecturer's own slides and notes into short
  comprehension checks, which the lecturer reviews and approves.
- During the class, it delivers a checkpoint every 15 to 20 minutes, classifies each
  answer as **mastered**, **partial** or **struggling**, and tracks engagement from
  participation signals that are processed on the student's own device.
- It shows the lecturer, in real time, who is following and who is lost, with an
  explanation for every alert, while there is still time to act.

C.L.I.P is **not** a grading system, a proctoring tool or a replacement for the lecturer.
The AI suggests and the lecturer decides. Models run locally.
Optional student camera and microphone attention indicators are processed in
the student's browser, with only derived measurements transmitted to the
server. Separately, lecturers can explicitly enable live microphone
transcription. Audio chunks are temporarily sent to C.L.I.P's backend for local
speech recognition. Recognized transcript text is stored and automatically
shared with enrolled course students and the catch-up assistant as an
unreviewed transcript. The lecturer microphone may also capture nearby voices.
Optional Teams transcript imports can create private draft teaching minutes
for lecturer review. Raw camera video and microphone recording files are not
stored through these features.

The platform serves three roles: **students**, who answer checkpoints and see their own
progress; **lecturers**, who prepare material and run the live class; and
**administrators**, who import the timetable and rosters and govern access.

## Project materials

| Material | Where |
|---|---|
| Explainer film (2:27, with English captions) | [clip-explainer.mp4](showcase/assets/clip-explainer.mp4) · [captions](showcase/assets/clip-explainer.vtt) |
| Marketing materials: poster, roll-up banner and business card | [docs/deliverables/marketing](docs/deliverables/marketing/README.md) |
| Showcase website: product tour, the explainer film, a checkpoint to run as the lecturer and the camera demo | [cliplearning.netlify.app](https://cliplearning.netlify.app) · [source and local preview](showcase/) |
| Informational website and user guides | [site/](site/README.md) · [Word guide](site/clip-user-guide.docx) |
| Figma prototype of the student meeting helper | [Figma](https://www.figma.com/make/jo2GCIds0CExSKltEoG5tZ/Student-Meeting-Helper) |

The submitted documents are listed under [Submitted documents](#submitted-documents);
what remains to publish is tracked in [issue #257](https://github.com/ShezinKhais/Cognitive_Learning_Intelligence_Platform/issues/257).

## Architecture

C.L.I.P is organised in three layers. The Teams client and the web frontend present it,
a single FastAPI process runs the REST API, the live WebSocket hub, the Teams bot and the
AI pipeline, and PostgreSQL with pgvector holds everything that must outlive a session.

```
+--------------------------------------------------------------------------+
|                           Presentation layer                             |
|  Microsoft Teams: meeting side panel, personal tabs    React + Vite app  |
|  Student panel | Lecturer dashboard | Admin console | Consent and login  |
+-------------+-------------------------------+----------------------------+
              | HTTPS (REST, /api/v1)         | WebSocket (/ws/session)
              v                               v
+--------------------------------------------------------------------------+
|                     Application and AI layer (FastAPI)                   |
|                                                                          |
|  Auth, RBAC, consent     Session lifecycle        Teams bot (/teams)     |
|  Timetable and roster    Live classroom: question  Meeting start and end  |
|  import                  cycle, answers, prompts,                        |
|                          presence, alerts                                |
|                                                                          |
|  Content pipeline:  upload -> extraction -> chunking -> embeddings       |
|                     -> question generation -> lecturer review            |
|  Engagement and comprehension analytics, explainability                  |
+-------------+-------------------------------+----------------------------+
              | SQLAlchemy (async)            | HTTP
              v                               v
+-------------------------------+   +--------------------------------------+
|  PostgreSQL 16 + pgvector     |   |  Ollama (local)                      |
|  users, consent, courses,     |   |  qwen2.5 for question generation     |
|  sessions, material, chunks,  |   |  nomic-embed-text for embeddings     |
|  questions, responses,        |   +--------------------------------------+
|  engagement, audit log        |
+-------------------------------+
```

- **Presentation.** Students use the meeting side panel during class and a personal tab
  outside it. Lecturers and administrators use personal tabs. The same React app runs
  outside Teams, which is how it is developed and tested until a tenant is available.
- **REST API.** Every route is versioned under `/api/v1`, and the whole interface is
  generated into `backend/openapi.json`, which CI keeps in step with the code.
- **Live classroom.** One WebSocket per participant carries questions, answers,
  feedback, attention prompts, presence and alerts. Events are numbered per channel, so
  a client that reconnects is replayed what it missed. The contract is
  `backend/events.schema.json`.
- **Teams bot.** Teams posts meeting start and end events to the bot, which starts and
  ends the linked C.L.I.P session. Until a tenant is available, a mock adapter posts the
  same events.
- **AI.** Models run locally through Ollama. Camera and microphone signals are processed
  in the student's browser, and only numeric indicators reach the server.

The diagrams below come from the design-stage presentation. The current setup
and runtime flow are described in [Deployment](docs/operations/deployment.md),
[Live lecturer transcription](docs/features/live-transcription.md) and
[Session catch-up](docs/features/session-catchup.md).

![System architecture](docs/images/architecture-master.png)

<details>
<summary>Component diagram</summary>

![Component diagram](docs/images/component-diagram.png)

</details>

<details>
<summary>Data flow diagram</summary>

![Data flow diagram](docs/images/data-flow-diagram.png)

</details>

<details>
<summary>Use case diagram</summary>

![Use case diagram](docs/images/use-case-diagram.png)

</details>

## AI Pipeline

The AI work is split into what happens before a class, which can take minutes, and what
happens during it, which must take seconds.

```
 BEFORE THE CLASS                                  DURING THE CLASS
 ----------------                                  ----------------
 Lecturer uploads PDF / PPTX / DOCX / TXT          Session starts (dashboard or Teams)
          |                                                 |
          v                                                 v
 [1] Extraction and chunking                       [3] Question cycle
     text, slides, tables -> chunks                    every 15-20 min, 30 s window
          |                                                 |
          v                                                 v
 [2] Embeddings and question generation            [4] Classification and feedback
     nomic-embed-text -> pgvector                      mastered / partial / struggling
     qwen2.5 + retrieved chunks -> questions                |
          |                                                 v
          v                                        [5] Engagement and alerts
 Lecturer reviews: approve, edit,                      engagement score per student,
 regenerate or reject                                  class comprehension alert,
          |                                            attention prompts
          v                                                 |
 Approved questions staged for the session                  v
                                                   Lecturer dashboard, with reasons
```

### Phase 1 - Extraction and chunking

**Input:** a PDF, PPTX, DOCX or TXT file uploaded by the lecturer, up to 50 MB
(`MAX_UPLOAD_BYTES`).

The upload is written to storage and answered with `202 Accepted` at once. Extraction
runs in a background worker, off the event loop, so a large deck never stalls a live
class on the same server. Text, slide structure and tables are extracted, split into
chunks, and progress is pushed to the lecturer's own WebSocket channel stage by stage.

### Phase 2 - Embeddings and question generation

Each chunk is embedded with `nomic-embed-text` (768 dimensions) and stored in pgvector.
Questions are generated by `qwen2.5` from retrieved chunks, so every question is grounded
in the lecturer's material and carries the slide it came from. Malformed drafts (an answer
key that points at no option, repeated options) are dropped before storage. Nothing
reaches students until the lecturer approves it.

### Phase 3 - The live question cycle

Once a session starts, the classroom delivers an approved question every 15 to 20 minutes
(`CHECKPOINT_INTERVAL_MIN_SECONDS`, `CHECKPOINT_INTERVAL_MAX_SECONDS`), or when the
lecturer sends one manually. Easy, medium and hard questions allow 25, 35 and 45 seconds,
respectively. A lecturer can set a class-wide window, and a deployment can set its
own default with `CHECKPOINT_RESPONSE_WINDOW_SECONDS`. Remove this variable from
existing environment files to enable difficulty-based defaults. Pausing the class
pauses the next-checkpoint countdown. An already-open question retains its response
window, including for students who join before it closes.

### Phase 4 - Classification and feedback

Multiple-choice answers are scored deterministically against the lecturer-approved answer
key, and the feedback cites the slide the question came from. A right answer is labelled
**mastered** and a wrong one **struggling**. Free-text answers are marked in the
background against the question's reference answer and key points, as **mastered**,
**partial** or **struggling** with a confidence; a low-confidence mark is shown as
uncertain rather than as a verdict. Each student receives private feedback on their own
answer, and the correct answer is revealed when the window closes.

### Phase 5 - Engagement scoring and alerts

- **Engagement score.** Combines questions answered, response times, responses to
  attention prompts and, only with consent, on-device attention signals. Declining
  camera or microphone consent never lowers a score.
- **Attention prompts.** A private "are you still with us?" prompt after two missed
  questions in a row, capped at three per student per session.
- **Class comprehension alert.** Raised to the lecturer when at least 50% of at least five
  respondents are partial or struggling on a topic, with the reason shown.

### Phase 7 - Retention, deletion requests and the audit log

- **Retention.** A session becomes eligible for automatic purge 90 days after it ends. The purge
  removes everything the session holds: answers and their labels, engagement, prompts,
  alerts and attention summaries. Lecturer questions and uploaded material stay. Teams
  roster syncs hold participant names, so they are purged on their own received date.
- **Deletion requests.** An admin can ask for a session to be erased. A different admin
  approves the request before anything is deleted, and each step is recorded. Erasing a
  single student removes their own data and anonymises their account.
- **Audit log.** Every deletion step and every purge is recorded with who did it, to what
  and how many rows, never with content. Nothing deletes the audit log: not retention, and
  not a deletion request.

See [docs/features/governance.md](docs/features/governance.md).

## Tech Stack

| Layer | Technology |
|---|---|
| Client | Microsoft Teams app: meeting side panel, personal tabs, bot |
| Frontend | React, TypeScript, Vite, Tailwind CSS, TeamsJS |
| Backend | Python 3.12, FastAPI, Uvicorn, Pydantic |
| Real time | WebSockets, with per-channel sequence numbers and replay |
| Database | PostgreSQL 16 with pgvector, SQLAlchemy (async), asyncpg, Alembic |
| AI | Ollama (local): qwen2.5, nomic-embed-text |
| Document parsing | PDF, PPTX, DOCX and TXT extraction; CSV and XLSX for imports |
| Security | JWT access tokens, bcrypt, role-based access control, consent gating |
| Teams | Bot Framework token validation (PyJWT, RS256), Teams app manifest |
| Testing and CI | pytest, Ruff, GitHub Actions, contract drift checks |
| Infrastructure | Docker Compose for the database |

## Project Structure

```
.
+-- backend/
|   +-- app/
|   |   +-- api/v1/          REST routes and the WebSocket endpoint, versioned
|   |   +-- auth/            tokens, password handling, consent
|   |   +-- core/            configuration, database, errors, logging
|   |   +-- models/          SQLAlchemy tables
|   |   +-- realtime/        WebSocket hub and the live classroom
|   |   +-- repositories/    queries, kept out of the routes
|   |   +-- schemas/         request, response and event contracts
|   |   +-- services/        extraction, storage, jobs, pipeline, lifecycle, Teams bot
|   +-- migrations/          Alembic migrations
|   +-- scripts/             contract export, Teams packaging, mock meeting driver,
|   |                        load test (scripts/loadtest/), deployment smoke test,
|   |                        showcase preview server
|   +-- tests/               pytest, mirroring the app layout
|   +-- openapi.json         REST contract, generated
|   +-- events.schema.json   WebSocket contract, generated
+-- frontend/                React app: student, lecturer and admin interfaces
|   +-- src/                 pages, features and the Teams integration
|   +-- e2e/                 Playwright browser tests
|   +-- eval/                camera and microphone evaluation pages
+-- teams-app/               Teams manifest, icons and packaging notes
+-- docs/                    documentation, indexed in docs/README.md
|   +-- features/            how each part of the product works
|   +-- teams/               Teams setup, demo and release acceptance
|   +-- operations/          deployment, backups, monitoring and recovery
|   +-- security/            security and privacy reviews
|   +-- testing/             client-side AI and student interface test reports
|   +-- evidence/            recorded database, backup and deployment checks
|   +-- integration/         cross-phase integration audits
|   +-- deliverables/        the poster
|   +-- images/              architecture and design diagrams
+-- deploy/                  database init script, backup scripts, demo environment template
+-- showcase/                public showcase website, with the camera demo in showcase/try/
+-- site/                    informational website and user guides
+-- samples/                 example timetable and roster CSVs
+-- docker-compose.yml       PostgreSQL with pgvector, for development
+-- docker-compose.demo.yml  database, backend and web on one machine, see docs/operations/deployment.md
+-- docker-compose.whisper.yml  optional overlay that adds live transcription
```

## Features

### Student

- Sign in, and grant or decline each kind of consent separately
- Answer live checkpoints in the Teams meeting side panel
- Private feedback on each answer, and the correct answer when the question closes
- Private attention prompts, answered with "I'm here" or dismissed
- Attention signals, worked out on the device and sent as numbers, each kind only with
  its own consent
- A private prompt when those signals stay low, and a way to say which breakout room
  they are in
- Classes resume where they left off after a dropped connection
- Free-text answers marked against the question's key points, in the background
- Socratic tutor that searches the lecturer’s material first and labels general Ollama
  guidance when the material does not cover the topic. Students can ask what they missed
  during class to get a recap from the shared transcript and minutes.
- Private completed tutor exchanges are saved to the student account for up to the configured
  retention period (at most 90 days), capped at 500 exchanges. Students can delete them from
  My data, including after withdrawing terms consent.
- Live and post-session catch-up from lecturer-published discussion minutes, with time windows and source links
- Optional live lecturer microphone transcription feeding student catch-up automatically, with explicit opt-in and local server speech processing
- Optional post-meeting Teams transcript import and AI-drafted minutes, reviewed by the lecturer before publication
- Optional camera indicators, with a three-second personal calibration for every student when
  the camera starts, worked out on the student's own device, and only the derived figures sent
- A summary after each session with what to revisit, past session reviews and progress
  over time
- **What should I revise?** in the session review tutor lets you choose a subject, then highlights
  marked checkpoints from its completed lessons in order, with source excerpts when available.
- Request special consideration, and see its decision

### Lecturer

- Upload lecture material and follow its processing live; rename, re-file or delete it
- Review generated questions: approve, edit, regenerate or reject, singly or in bulk
- Create, start, pause, resume and end sessions, from the dashboard or from Teams
- Send a question manually or queue it for the next automatic checkpoint from the Teams side panel
- Open private class updates from Teams Activity or the side panel when ready
- Live view of who is present, who answered and how the class is doing
- Class comprehension alerts with the reason for each
- Link a session to a Teams meeting so the meeting starts and ends it
- A session report with a PDF, built from what the session stored
- Breakout room status and silence alerts, from the rooms students say they are in

### Administrator

- Import the timetable and student rosters from CSV or XLSX: clashes are found and
  names matched against existing accounts. Saving the imported sessions and enrolments
  is in review (#240, in #278)
- Add a class list to a course at once, pasted or from a CSV, with a preview first,
  and create the missing student accounts (#293)
- System status: database and model availability
- An audit record of every change made on a user's behalf, filterable in governance
- Data retention: preview what is due for deletion and run the purge
- Deletion requests: review, approve, reject and carry out
- Review students' special consideration requests

## API Endpoints

All routes are under `/api/v1`. Interactive documentation is served at `/docs` in
development, and the full contract is in `backend/openapi.json`, which CI checks against
the code. The table below lists the main routes; every route in the contract is
implemented.

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/health` | none | Liveness, and whether Teams is configured |
| GET | `/ready` | none | Whether PostgreSQL and Ollama are reachable |
| POST | `/auth/login` | none | Sign in: an access token, and the httpOnly refresh cookie. 429 after too many failures from one address |
| POST | `/auth/refresh` | refresh cookie | A fresh access token, within 12 hours of signing in. Needs `X-CLIP-Refresh: 1` |
| POST | `/auth/logout` | refresh cookie | Drop the refresh cookie. Needs `X-CLIP-Refresh: 1` |
| GET | `/auth/me` | any | The signed-in user, with role and consents |
| POST | `/auth/consent` | any | Grant or withdraw one kind of consent |
| POST | `/admin/timetable` | admin | Import the timetable CSV |
| POST | `/admin/roster` | admin | Import a course roster CSV |
| POST | `/materials` | lecturer, admin | Upload a lecture file for processing |
| GET | `/materials` | lecturer, admin | List uploaded material |
| GET | `/materials/{material_id}` | lecturer, admin | One material and its processing state |
| GET | `/materials/{material_id}/questions` | lecturer, admin | Generated questions for review |
| PATCH | `/materials/{material_id}/questions/{question_id}` | lecturer, admin | Approve, edit or reject a question |
| POST | `/materials/{material_id}/questions/{question_id}:regenerate` | lecturer, admin | Generate a replacement question |
| POST | `/materials/{material_id}/questions:bulk` | lecturer, admin | Review several questions at once |
| POST | `/sessions` | lecturer, admin | Create a session for a course |
| GET | `/sessions` | any | The caller's sessions: a lecturer's own, a student's courses' |
| GET | `/sessions/{session_id}` | any | One session the caller may see |
| GET | `/sessions/{session_id}/readiness` | lecturer, admin | Whether the session has anything to deliver |
| POST | `/sessions/{session_id}/start` | lecturer, admin | Start the class |
| POST | `/sessions/{session_id}/pause` | lecturer, admin | Pause the class and its question timer |
| POST | `/sessions/{session_id}/resume` | lecturer, admin | Resume the class |
| POST | `/sessions/{session_id}/end` | lecturer, admin | End the class |
| GET | `/sessions/{session_id}/questions` | lecturer, admin | Approved questions that can be delivered |
| POST | `/sessions/{session_id}/questions/{question_id}:deliver` | lecturer, admin | Send a question now |
| GET | `/sessions/{session_id}/responses` | any | Answers received; a student sees only their own |
| GET | `/sessions/{session_id}/engagement` | lecturer, admin | Engagement score per student |
| GET | `/sessions/{session_id}/topics` | lecturer, admin | How each topic went |
| GET | `/sessions/{session_id}/alerts` | lecturer, admin | Class comprehension alerts |
| POST | `/sessions/{session_id}/alerts/{alert_id}/acknowledge` | lecturer, admin | Mark an alert as seen |
| POST | `/sessions/{session_id}/chat` | student | Ask the Socratic tutor or catch up from discussion minutes, streamed |
| GET | `/sessions/{session_id}/discussion` | course student, owner, admin | Read published session minutes |
| GET | `/sessions/{session_id}/discussion/transcripts` | owner, admin | List available transcripts for the linked ended class |
| POST | `/sessions/{session_id}/discussion/transcript-draft` | owner, admin | Generate private draft minutes from the selected Teams transcript |
| PUT / DELETE | `/sessions/{session_id}/discussion/{note_id}` | owner, admin | Publish, correct or remove a discussion note |
| POST | `/sessions/{session_id}/reports` | lecturer, admin | Build the session report |
| GET | `/reports/{report_id}` | lecturer, admin | The report, once built |
| GET | `/reports/{report_id}/pdf` | lecturer, admin | The report as a PDF |
| GET | `/sessions/{session_id}/summary/{student_id}` | student, staff | A student's performance summary: their own, or for the session's staff |
| POST | `/governance/deletion-requests` | admin | Ask for a session's or student's data to be erased |
| GET | `/governance/deletion-requests` | admin | List deletion requests, by status |
| GET | `/governance/deletion-requests/{request_id}` | admin | One deletion request |
| POST | `/governance/deletion-requests/{request_id}/approve` | admin | Approve it (not the admin who asked) |
| POST | `/governance/deletion-requests/{request_id}/reject` | admin | Reject it |
| POST | `/governance/deletion-requests/{request_id}/execute` | admin | Carry out an approved request (a session or a student) |
| GET | `/governance/audit-log` | admin | Browse the audit log |
| GET | `/governance/retention/preview` | admin | What the retention purge would delete |
| POST | `/governance/retention/run` | admin | Run the purge (needs `"confirm": true`) |
| GET | `/governance/history/{student_id}` | admin | A student's kept summaries (audited) |
| GET | `/me/data` | student | Download your own data as JSON |
| POST | `/me/deletion-request` | student | Ask for your own data to be erased (needs `"confirm": true`) |
| GET | `/me/deletion-request` | student | Where your latest request stands |
| WS | `/ws/session` | token | Live classroom events, see `events.schema.json` |

The Teams meeting routes (`/meetings/{meeting_id}`, `/meetings/events`) and the bot
endpoint (`/teams/messages`) are described in `teams-app/README.md`.

## Getting Started

### Prerequisites

- Python 3.11 to 3.13 (CI uses 3.12)
- Node.js LTS
- Docker, for the database
- [Ollama](https://ollama.com), for the local models

Configuration lives in `backend/.env`, copied from `backend/.env.example`. The defaults
work for local development.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection, matching `docker-compose.yml` |
| `OLLAMA_BASE_URL` | Where Ollama is listening |
| `CLIENT_ID`, `CLIENT_SECRET`, `TENANT_ID` | Teams bot registration; leave empty to run without Teams |

### Setup

```bash
# 1. Database
docker compose up -d

# 2. Models
ollama pull qwen2.5
ollama pull nomic-embed-text

# 3. Backend, on http://localhost:8000
cd backend
python -m venv .venv
.venv/Scripts/activate      # Windows
source .venv/bin/activate   # macOS and Linux
pip install -e ".[dev]"
cp .env.example .env
alembic upgrade head
uvicorn app.main:app --reload

# 4. Frontend, on http://localhost:5173 (in a second terminal from the repository root)
cd frontend
npm ci
npm run dev
```

Check that everything came up:

```bash
curl http://localhost:8000/api/v1/ready
```

It reports whether PostgreSQL and Ollama are reachable, and names what is wrong when they
are not.

Run the backend as a single process. A live session's question timer is held in the
process that runs it, so with `WEB_CONCURRENCY` above 1 the backend warns in development
and refuses to start in production.

### Demo Accounts

Development builds seed one account per role, held in memory. Production reads accounts
from the database only, so these do not exist there.

| Role | Email | Password |
|---|---|---|
| Student | `student@clip.example.com` | `StudentPass123!` |
| Lecturer | `lecturer@clip.example.com` | `LecturerPass123!` |
| Administrator | `admin@clip.example.com` | `AdminPass123!` |

`samples/` holds a timetable and roster to import as the administrator.

### Simulated Teams meeting panel

The student meeting panel can be exercised before a Microsoft 365 tenant is available.
Set `VITE_TEAMS_MOCK_ENABLED=true` in `frontend/.env`, sign in as a student, ensure an
assigned session has a `teams_meeting_id`, and open:

```text
/teams/meeting?teamsMock=1&meetingId=THE_TEAMS_MEETING_ID&theme=dark
```

Use `default`, `dark`, `contrast`, or `glass` for the theme. Without `teamsMock=1`, the
page uses the official TeamsJS context when embedded in Teams and remains in standalone
mode in an ordinary browser. Production deployments should leave
`VITE_TEAMS_MOCK_ENABLED` unset or false. Context values are routing hints only; the
production bundle also disables simulation regardless of that setting. The existing
C.L.I.P login and assigned-session response remain the authorization boundary.

### Running with Microsoft Teams

The Teams integration stays dormant until a tenant is available: `/health` reports
`teams_configured: false` and the app runs standalone. `teams-app/README.md` covers
building the app package, the dev tunnel, and driving meeting events without Teams
through the mock adapter.

### Checks

CI runs the same checks, from `backend/`:

```bash
ruff check . && ruff format --check .
pytest -q
python scripts/export_contract.py --check
```

The tests need the database from `docker compose up -d`. The frontend has its own:
`npx tsc -b`, `npm run lint` and `npm run build` from `frontend/`.

After changing any schema, regenerate the contract with
`python scripts/export_contract.py` and commit it.

### Troubleshooting

For shared ports, frontend/backend connection configuration and outstanding
cross-phase gaps and current verification, see [the latest integration audit](docs/integration/integration-audit-2026-10-19.md).

| Problem | Cause | Fix |
|---|---|---|
| `/ready` reports the database unavailable | The container is not running | `docker compose up -d`, and check Docker Desktop is started |
| Many tests are skipped | The test database is unreachable | Start the database; the suite skips database tests without it |
| `/ready` reports Ollama unavailable | Ollama is not running or the models are missing | Start Ollama and run both `ollama pull` commands |
| Backend refuses to start in production | More than one worker, or a required store is not registered | Run a single process; the log names what is missing |
| CI fails on the contract check | A schema changed without regenerating | `python scripts/export_contract.py`, then commit both files |
| Teams routes answer 503 | No bot registration is configured | Expected until a tenant exists; use the mock adapter |

## Database Schema

![Entity relationship diagram](docs/images/erd.png)

| Table | Purpose |
|---|---|
| `user`, `student` | Accounts, roles and student profiles |
| `consent` | Each consent decision, granted or withdrawn, with its time |
| `course` | Courses from the imported timetable, and their rosters |
| `session` | A class: its course, lecturer, schedule and status |
| `session_participant`, `session_activity` | Who attended, and when they joined and left |
| `material`, `material_processing_status` | Uploaded files and their progress through the pipeline |
| `extraction_element`, `rag_chunk` | Extracted content and its embedded chunks (pgvector) |
| `question` | Generated questions and their review state |
| `delivered_question` | Each question as delivered in a session, and how it closed |
| `student_response`, `missed_response` | Answers received, and questions a student let pass |
| `comprehension_result` | The label and feedback for each answer |
| `engagement_record` | Engagement scores over a session |
| `dynamic_prompt` | Attention prompts sent, and how each was answered |
| `breakout_room` | Breakout groups (Phase 6) |
| `ai_model_run` | Which model produced what, for explainability |
| `audit_log` | Security and governance events: who did what, to what, and when. Counts and identifiers only, never content, and never deleted |
| `attention_signal_summary` | One row per student per minute of on-device attention indicators, with no raw media |
| `deletion_request` | A request to erase a session's or student's data, and who approved it |

## Privacy and Security

These are enforced in code, not only promised in documentation.

The [privacy notice](frontend/src/pages/PrivacyPage.tsx) and [terms of use](frontend/src/pages/TermsPage.tsx)
are served by the app at `/privacy` and `/terms`, open to anyone, and linked from sign-in,
the consent screen and the Teams manifest. Their wording awaits team and university approval.

- Student camera and microphone processing happens on the device. Only derived
  indicators reach the server.
- With lecturer consent, short microphone audio chunks are temporarily sent to
  C.L.I.P's backend for local speech recognition. Raw audio recordings are not
  stored. Recognized transcript text is stored and automatically shared with
  enrolled course students and the catch-up assistant as an unreviewed transcript.
  The lecturer microphone may also pick up nearby voices.
- Optional Teams transcript imports create private draft teaching minutes.
  Lecturers review and explicitly publish them before students can access
  the approved minutes.
- Stored transcripts, published minutes and private drafts follow the
  applicable access, retention, deletion and backup rules.
- Student attention consent is separate from lecturer transcription and
  institutional Teams transcription permissions.
- Every monitoring feature needs its own consent. Declining one never blocks another, and
  never lowers a student's score.
- Engagement and comprehension are measured separately, and neither is an assessment.
- Every role is checked on the server; Teams context is never trusted for authorisation.
- The automatic retention purge removes expired session data under the project’s 90-day policy.

## Project Status

Work is organised into nine phases. Each phase is a slice across all six workstreams
rather than a component, so every phase ends with something that runs end to end. The
[milestones](../../milestones) are the source of truth for status per issue.

| Phase | Covers | State |
|---|---|---|
| 0 | Repository, CI, database and feasibility spikes | Done |
| 1 | Data and API spine: authentication, RBAC, consent, the API contract | Done |
| 2 | Content and question pipeline | Done |
| 3 | Live session core: WebSocket hub, question cycle, session lifecycle | Done |
| 4 | Microsoft Teams integration | Done |
| 5 | AI intelligence layer: free-text classification, Socratic chatbot | Done |
| 6 | Attention signals and breakout groups | Done |
| 7 | Reporting, retention and governance | Done |
| 8 | Hardening, load testing and delivery | In progress: the submission documents (#257) and the consolidated test plan (#175) remain. Release acceptance in the real tenant (#234, #239) and load on target hardware (#254) were closed as not planned |

![Project timeline](docs/images/gantt.png)

## Documentation

| Guide or evidence | Repository link |
|---|---|
| Local setup | [Getting started](#getting-started) |
| Teams setup and roles | [Demo quickstart](docs/teams/teams-demo-quickstart.md) and [tenant setup](docs/teams/teams-tenant-setup.md) |
| Release validation | [Teams release acceptance](docs/teams/teams-release-acceptance.md) |
| Test plan and execution evidence | [Evidence tracker](https://github.com/ShezinKhais/Cognitive_Learning_Intelligence_Platform/issues/175), [demo integration evidence](docs/evidence/demo-integration.md), [student browser test report](docs/testing/phase8-ai2-test-report.md) and [database recovery evidence](docs/operations/database-integrity-and-recovery.md) |
| Security and privacy reviews | [Review index](docs/security/README.md) |
| Everything else | [Documentation index](docs/README.md) |

### Submitted documents

> The submitted documents are stored in [docs/deliverables](docs/deliverables/). Each link
> is added once the document is published (compiled by Nour, #257).

| Document | Link |
|---|---|
| Proposal | [docs/deliverables/clip-proposal.pdf](docs/deliverables/clip-proposal.pdf) |
| Planning and Feasibility Report | [docs/deliverables/clip-planning-feasibility-report.pdf](docs/deliverables/clip-planning-feasibility-report.pdf) |
| Requirements Analysis (SRS) | [docs/deliverables/clip-requirements-analysis.pdf](docs/deliverables/clip-requirements-analysis.pdf) |
| Design Document | [docs/deliverables/clip-design-document.pdf](docs/deliverables/clip-design-document.pdf) |
| Security and privacy reviews | [docs/security](docs/security/README.md) |
| Final Report | [docs/deliverables/clip-final-report.pdf](docs/deliverables/clip-final-report.pdf) |
| Poster | [docs/deliverables/marketing/clip-poster.pdf](docs/deliverables/marketing/clip-poster.pdf) |
| Roll-up banner and business card | [docs/deliverables/marketing](docs/deliverables/marketing/README.md) |
| Informational website and user guides | [Website source and local preview](site/README.md) · [Download the Word guide](site/clip-user-guide.docx) |
| Third-party licences | [docs/licenses.md](docs/licenses.md) |

### Reference documents

Written alongside the code, in `docs/`:

| Document | Covers |
|---|---|
| [AI gateway](docs/features/ai-gateway.md) | The one route every model call takes: queue, deadlines, retries, fallback |
| [Live lecturer transcription](docs/features/live-transcription.md) | Microphone capture, local speech model, automatic catch-up, consent and setup |
| [Session catch-up](docs/features/session-catchup.md) | Lecturer minutes, live/post-session catch-up, time windows and citations |
| [Tutor chat](docs/features/tutor-chat.md) | `POST /sessions/{session_id}/chat` and what the tutor may be told |
| [Attention signals](docs/features/attention-signals.md) | How `signal.attention` becomes per-minute summaries for the analytics layer |
| [Attention signals and breakout rooms](docs/features/signals-and-rooms.md) | `signal.attention`, `room.confirm`, `room.status`, private refocus prompts and room alerts |
| [Reports and scheduled jobs](docs/features/reports.md) | The session report and its PDF, the scheduler and the retention purge |
| [Deployment](docs/operations/deployment.md) | Running the stack outside development |
| [Breakout rooms in Teams](docs/teams/breakout-rooms-teams.md) | What Teams lets an app do with breakout rooms, and why students confirm their own room |
| [Governance](docs/features/governance.md) | The audit log, retention and deletion requests |
| [Backup and restore](docs/operations/backup-restore.md) | Taking and restoring a database backup |
| [Load and recovery](docs/operations/load-and-recovery.md) | The load-test harness and how the system behaves under failure: historical baseline of 67 checks with 40 students on 21 October 2026 |
| [Teams frontend security](docs/security/teams-frontend-security.md) | Deployment security requirements for the Teams tab |
| [Monitoring](docs/operations/monitoring.md) | Error groups, the outage and error-spike alerts, triage and the synthetic check |
| [Student engagement history](docs/features/student-engagement-history.md) | What a student is shown about their own engagement, and what they never are |

Older audits and phase reports in `docs/` (`integration-audit-*`, `integration-candidate`,
`phase-integration`, `phase6-*` to `phase8-*`) are dated snapshots. They record what was
true when written; where they list a feature as missing, this README and the code are
current.

## Team

Team 4, CSIT321 Capstone Project, University of Wollongong in Dubai, 2026.

| Name | Student ID | Workstream | GitHub |
|---|---|---|---|
| Aliyeh Afshoonkar (Team Leader) | 8515268 | Cyber Security 2 | [@aliyeh-afk](https://github.com/aliyeh-afk) |
| Luna Zidan | 8501026 | AI 1 | [@lunazidan](https://github.com/lunazidan) |
| Joel Raju | 8880840 | AI 2 | [@joel-cdev](https://github.com/joel-cdev) |
| Hunain Raza | 8155069 | Cyber Security 1 | [@hunainraza1](https://github.com/hunainraza1) |
| Nour Abufadda | 8331820 | BBIS | [@nourabufadda](https://github.com/nourabufadda) |
| Shezin Khaiser | 8419277 | General Computer Science | [@ShezinKhais](https://github.com/ShezinKhais) |

**Supervisor:** Dr. Farhad Oroumchian, Faculty of Engineering and Information Sciences.

## Acknowledgements

We thank Dr. Farhad Oroumchian for his supervision and guidance throughout the project,
and the University of Wollongong in Dubai for its support.
