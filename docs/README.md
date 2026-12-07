# Documentation

Everything about C.L.I.P beyond the [main README](../README.md), grouped by what you are
trying to do.

| Folder | Read it when you want to know |
|---|---|
| [features/](#features) | How a part of the product works and why it was built that way |
| [teams/](#teams) | How to set up, run and accept the Microsoft Teams app |
| [operations/](#operations) | How to deploy, back up, monitor and recover the system |
| [security/](security/README.md) | What the security and privacy reviews tested, found and fixed |
| [testing/](#testing) | How the client-side AI and the student interface were tested |
| [evidence/](#evidence) | The recorded results of database, backup and deployment checks |
| [integration/](#integration) | How the work of each phase was brought together and checked |
| [deliverables/](deliverables/) | The poster |
| [images/](images/) | Architecture, component, data-flow, use-case, ERD and Gantt diagrams |

Third-party licences are listed in [licenses.md](licenses.md).

## Features

| Document | Covers |
|---|---|
| [AI gateway](features/ai-gateway.md) | The one route every model call takes: queue, deadlines, retries, fallback |
| [Tutor chat](features/tutor-chat.md) | The tutor's chat route and what the tutor may be told |
| [Live lecturer transcription](features/live-transcription.md) | Microphone capture, the local speech model and automatic catch-up |
| [Session catch-up](features/session-catchup.md) | Lecturer minutes, live and post-session catch-up, citations |
| [Question bank and lessons](features/lesson-question-bank.md) | How lecturers keep questions and choose them for a lesson |
| [Attention signals](features/attention-signals.md) | How device signals become per-minute summaries |
| [Attention signals and breakout rooms](features/signals-and-rooms.md) | Signal and room events, refocus prompts and room alerts |
| [Reports and scheduled jobs](features/reports.md) | The session report and its PDF, the scheduler and the retention purge |
| [Student engagement history](features/student-engagement-history.md) | What a student is shown about their own engagement |
| [Student data controls](features/student-data-controls.md) | The student's own My data page |
| [Governance](features/governance.md) | Retention, deletion requests and the audit log |

## Teams

| Document | Covers |
|---|---|
| [Quick start](teams/teams-demo-quickstart.md) | Running the Teams demo |
| [Tenant setup](teams/teams-tenant-setup.md) | Installing C.L.I.P in the team's Teams tenant |
| [Local Teams panel](teams/local-teams-demo.md) | Trying the meeting panel without Teams |
| [Checkpoint notifications](teams/teams-checkpoint-notifications.md) | The card the bot posts in the meeting chat when a checkpoint opens |
| [Breakout rooms](teams/breakout-rooms-teams.md) | What Teams lets an app do with breakout rooms |
| [Release acceptance](teams/teams-release-acceptance.md) | The checks a Teams release must pass |

## Operations

| Document | Covers |
|---|---|
| [Deployment](operations/deployment.md) | Running the stack outside development |
| [Backup and restore](operations/backup-restore.md) | Taking and restoring a database backup |
| [Database integrity and recovery](operations/database-integrity-and-recovery.md) | Integrity checks and recovery evidence |
| [Monitoring](operations/monitoring.md) | Error groups, alerts, triage and the synthetic check |
| [Restart behaviour](operations/restart-behaviour.md) | What a backend restart keeps and loses |
| [Load and recovery](operations/load-and-recovery.md) | The load-test harness and behaviour under failure ([raw results](operations/load-test-results.json)) |

## Testing

| Document | Covers |
|---|---|
| [Device indicator validation](testing/device-indicator-validation.md) | Held-out camera and microphone evaluation |
| [Phase 6: local indicators](testing/phase6-ai2-local-indicators.md) | On-device attention indicators |
| [Phase 7: student session review](testing/phase7-ai2-student-review.md) | The student's review of a past session |
| [Phase 8: student interface test report](testing/phase8-ai2-test-report.md) | The student interface and client-side AI |
| [Revision and catch-up acceptance](testing/student-review-catchup-acceptance.md) | Acceptance of student revision and catch-up |

## Evidence

| Document | Covers |
|---|---|
| [Demo integration](evidence/demo-integration.md) | The integrated demo deployment |
| [Backup operations](evidence/backup-operations.md) | Scheduled backups |
| [Restore drill](evidence/restore-drill.md) | Restoring a backup |
| [Migration rollback](evidence/rollback.md) | Rolling a migration back |
| [Integrity](evidence/integrity.md) | Database integrity checks |
| [Deletion test](evidence/deletion-test.md) | Deleting a session and a student |
| [Purge simulation](evidence/purge-simulation.md) | The retention purge |
| [Performance](evidence/performance.md) | Query performance |
| [OCR in the container](evidence/ocr-container-verification.md) | OCR in the deployed container |
| [Teaching pilot](evidence/teaching-pilot.md) | The plan for an optional classroom trial |

## Integration

| Document | Covers |
|---|---|
| [Integration audit, 19 October](integration/integration-audit-2026-10-19.md) | The latest post-merge audit |
| [Integration audit, 17 October](integration/integration-audit-2026-10-17.md) | The merged-main audit before it |
| [Integration candidate](integration/integration-candidate.md) | The combined integration candidate |
| [Cross-phase checkpoint](integration/phase-integration.md) | The cross-phase integration checkpoint |
