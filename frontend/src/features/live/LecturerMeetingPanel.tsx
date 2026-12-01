import { useCallback, useEffect, useReducer, useRef, useState, type MouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, BellRing, ExternalLink, Pause, Play, Settings2, Square, X } from 'lucide-react'

import { ApiError } from '../../api'
import { buttonStyles } from '../../components/ui/button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import { Panel, Tag } from '../../components/ui/primitives'
import { useDocumentTitle } from '../../components/ui/useDocumentTitle'
import { panelLinks } from '../../teams/lecturerMeeting'
import { Link } from 'react-router'
import { openInTeamsDialog } from '../../teams/teamsClient'
import { statusLabel, statusTone } from '../sessions/format'
import { getSession, listAllResponses, type SessionSummary } from '../sessions/sessionsApi'
import { averageStudentAccuracy, type PerformanceAverage } from './lecturerPerformance'
import AiControlsPanel from './AiControlsPanel'
import LessonQuestionPlan from './LessonQuestionPlan'
import ManualQuestionTrigger from './ManualQuestionTrigger'
import RoomsPanel from './RoomsPanel'
import TeamsUpdatesSection from './TeamsUpdatesSection'
import ShareToStageButton from './ShareToStageButton'
import { initialLifecycle, lifecycleReducer } from './panelLifecycle'
import {
  getSessionReadiness,
  runSessionAction,
  type SessionLifecycleAction,
  type SessionReadiness,
} from './sessionActions'
import { useLiveSession, type LiveAlert, type LiveAlertKind, type LiveQuestion } from './useLiveSession'

const ALERT_KIND: Record<LiveAlertKind, string> = {
  topic_difficulty: 'Topic difficulty',
  student_disengagement: 'Student disengagement',
  breakout_inactive: 'Quiet breakout room',
}

// The side panel is narrow, so it keeps the newest few. The rest are on the
// full dashboard.
const ALERTS_SHOWN = 3

// Material can finish processing, or questions be approved, on the full
// dashboard while this panel is open, so readiness is checked again.
const READINESS_RECHECK_MS = 10_000

function secondsUntilClose(question: LiveQuestion | null): number {
  const closesAt = question ? Date.parse(question.closes_at) : Number.NaN
  return Number.isNaN(closesAt) ? 0 : Math.max(0, Math.ceil((closesAt - Date.now()) / 1000))
}

/**
 * The lecturer's side panel in a Teams meeting: one narrow column with the
 * class controls, who is here and who has answered, and the latest alerts.
 * Everything else stays on the full dashboard, which it links to.
 *
 * A new alert pops up at the top of the panel and stays until the lecturer
 * dismisses or acknowledges it, since a toast that fades while they are
 * presenting is easy to miss.
 */
export default function LecturerMeetingPanel({ sessionId }: { sessionId: string }) {
  const { connectionStatus, sessionState, activeQuestion, closedQuestion, alerts, rooms, sessionNotice, acknowledgeAlert } =
    useLiveSession(sessionId)

  const [showTools, setShowTools] = useState(false)
  const toolsTrigger = useRef<HTMLButtonElement>(null)
  const toolsHeading = useRef<HTMLHeadingElement>(null)
  const movedView = useRef(false)
  useEffect(() => {
    if (!movedView.current) return
    const destination = showTools ? toolsHeading.current : toolsTrigger.current
    destination?.focus()
  }, [showTools])

  const [lessonPlanPending, setLessonPlanPending] = useState(false)
  const [details, setDetails] = useState<SessionSummary | null>(null)
  const [readiness, setReadiness] = useState<SessionReadiness | null>(null)
  const [readinessFailed, setReadinessFailed] = useState(false)
  const [lifecycle, report] = useReducer(lifecycleReducer, initialLifecycle)
  const [working, setWorking] = useState<SessionLifecycleAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmingEnd, setConfirmingEnd] = useState(false)
  const [secondsRemaining, setSecondsRemaining] = useState(0)
  const [answered, setAnswered] = useState<number | null>(null)
  const [performance, setPerformance] = useState<PerformanceAverage | null>(null)
  const [performanceFailed, setPerformanceFailed] = useState(false)
  const [performanceLoaded, setPerformanceLoaded] = useState(false)
  const [performanceRetry, setPerformanceRetry] = useState(0)
  const [acknowledging, setAcknowledging] = useState<string | null>(null)

  useDocumentTitle(details ? `Live, ${details.title}` : 'Live session')

  useEffect(() => {
    let cancelled = false
    getSession(sessionId).then((found) => {
      if (cancelled) return
      setDetails(found)
      report({ type: 'loaded', session: found })
    }, () => undefined)
    return () => {
      cancelled = true
    }
  }, [sessionId])

  useEffect(() => {
    if (sessionState) report({ type: 'socket', session: sessionState })
  }, [sessionState])

  const status = lifecycle.status ?? undefined
  const paused = lifecycle.paused

  const checkReadiness = useCallback(
    () =>
      getSessionReadiness(sessionId).then(
        (found) => {
          setReadiness(found)
          setReadinessFailed(false)
        },
        () => setReadinessFailed(true),
      ),
    [sessionId],
  )

  useEffect(() => {
    if (status !== 'prepared') {
      setReadiness(null)
      setReadinessFailed(false)
      return
    }
    void checkReadiness()
    const timer = window.setInterval(() => void checkReadiness(), READINESS_RECHECK_MS)
    const onFocus = () => void checkReadiness()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [status, checkReadiness])

  useEffect(() => {
    setSecondsRemaining(secondsUntilClose(activeQuestion))
    if (!activeQuestion) return
    const timer = window.setInterval(() => setSecondsRemaining(secondsUntilClose(activeQuestion)), 250)
    return () => window.clearInterval(timer)
  }, [activeQuestion])

  useEffect(() => {
    setAnswered(null)
    setPerformance(null)
    setPerformanceFailed(false)
    setPerformanceLoaded(false)
  }, [sessionId])

  // Reuse the lecturer-authorized response list for both the open-question
  // count and average marked checkpoint accuracy. No chatbot data is used.
  const openQuestionId = activeQuestion?.question_id ?? null
  useEffect(() => {
    const request = new AbortController()
    let loading = false
    // Keep the previous average visible while a new question loads.
    // Only clear the question-specific response count.
    setAnswered(null)

    if (status !== 'active' && status !== 'ended') return

    const load = async () => {
      if (loading || request.signal.aborted) return
      loading = true
      try {
        const responses = await listAllResponses(sessionId, request.signal)
        if (request.signal.aborted) return
        setPerformance(averageStudentAccuracy(responses))
        setPerformanceFailed(false)
        setPerformanceLoaded(true)
        setAnswered(openQuestionId
          ? responses.filter((response) => response.question_id === openQuestionId).length
          : null)
      } catch {
        if (!request.signal.aborted) {
          setPerformanceFailed(true)
          setPerformanceLoaded(true)
        }
      } finally {
        loading = false
      }
    }

    void load()

    // A finished class needs one final snapshot, not ongoing polling.
    // While teaching, poll only when a checkpoint is open.
    const timer = status === 'active' && openQuestionId
      ? window.setInterval(() => void load(), 4000)
      : null

    return () => {
      request.abort()
      if (timer !== null) window.clearInterval(timer)
    }
  }, [sessionId, openQuestionId, status, performanceRetry])

  async function act(action: SessionLifecycleAction) {
    setActionError(null)
    setWorking(action)
    try {
      // The reply is the server's own record, so it applies even while the
      // socket is reconnecting and cannot confirm the change.
      report({ type: 'action', session: await runSessionAction(sessionId, action) })
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'That could not be done. Try again.')
      if (action === 'start') void checkReadiness()
    } finally {
      setWorking(null)
    }
  }

  async function acknowledge(alertId: string) {
    setAcknowledging(alertId)
    try {
      await acknowledgeAlert(alertId)
    } catch {
      setActionError('The alert could not be acknowledged. Try again.')
    } finally {
      setAcknowledging(null)
    }
  }

  // The newest alert the lecturer has not dismissed yet.
  const dismissed = useRef(new Set<string>())
  const [, setDismissals] = useState(0)
  const popup = alerts.find((alert) => !dismissed.current.has(alert.alert_id)) ?? null
  function dismiss(alertId: string) {
    dismissed.current.add(alertId)
    setDismissals((count) => count + 1)
  }

  const busy = working !== null
  const live = status === 'active'
  const present = status === 'ended' || status === 'cancelled' ? 0 : (sessionState?.participant_count ?? null)

  return (
    <main className="min-h-screen bg-background px-3 py-4">
      <div className="mx-auto max-w-md space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{details?.course_code ?? 'C.L.I.P'}</p>
            <h1 className="line-clamp-2 text-lg font-bold leading-snug">{details?.title ?? 'Live session'}</h1>
          </div>
          {status && (
            <Tag tone={statusTone({ status, paused })}>{statusLabel({ status, paused })}</Tag>
          )}
        </header>

        {!showTools && (
          <button ref={toolsTrigger} type="button" className={buttonStyles({ intent: 'secondary', className: 'w-full' })}
            onClick={() => { movedView.current = true; setShowTools(true) }}>
            <Settings2 size={16} aria-hidden />
            Class tools
          </button>
        )}
        <div className="space-y-4" hidden={showTools}>
        {connectionStatus !== 'connected' && status !== 'ended' && status !== 'cancelled' && (
          <p role="status" className="text-sm text-muted-foreground">
            {connectionStatus === 'connecting' ? 'Connecting…' : 'Reconnecting… the counts may be behind.'}
          </p>
        )}

        <AnimatePresence initial={false}>
          {popup && (
            <motion.div
              key={popup.alert_id}
              role="alert"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-lg border border-warning/50 bg-warning/10 p-3"
            >
              <div className="flex items-start gap-2.5">
                <BellRing size={17} aria-hidden className="mt-0.5 shrink-0 text-warning" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-muted-foreground">{ALERT_KIND[popup.kind]}</p>
                  <p className="mt-0.5 text-sm font-semibold">{popup.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(popup.alert_id)}
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X size={15} aria-hidden />
                  <span className="sr-only">Dismiss</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <section aria-label="Class" className="rounded-lg border border-border bg-card p-3">
          <dl className="grid grid-cols-2 gap-3">
            <div>
              <dt className="text-xs text-muted-foreground">Present</dt>
              <dd className="text-2xl font-bold tabular-nums">{present ?? '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {activeQuestion ? 'Answered so far' : closedQuestion ? 'Answered last question' : 'Answered'}
              </dt>
              <dd className="text-2xl font-bold tabular-nums">
                {activeQuestion ? (
                  (answered ?? '-')
                ) : closedQuestion ? (
                  <>
                    {closedQuestion.respondents}
                    <span className="text-sm font-normal text-muted-foreground"> of {closedQuestion.eligible}</span>
                  </>
                ) : (
                  '-'
                )}
              </dd>
            </div>
          </dl>

          {(status === 'active' || status === 'ended') && (
            <div className="mt-3 border-t border-border pt-3">
              <p className="text-xs text-muted-foreground">Average checkpoint accuracy</p>
              {performanceFailed ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <p role="status" className="text-muted-foreground">
                    Results are temporarily unavailable.
                  </p>
                  <button
                    type="button"
                    className="font-medium text-info underline"
                    onClick={() => {
                      setPerformanceFailed(false)
                      setPerformanceLoaded(false)
                      setPerformanceRetry((value) => value + 1)
                    }}
                  >
                    Retry results
                  </button>
                </div>
              ) : !performanceLoaded ? (
                <p role="status" className="mt-1 text-sm text-muted-foreground">
                  Loading results…
                </p>
              ) : performance === null ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  No marked checkpoint answers yet.
                </p>
              ) : (
                <p className="mt-1">
                  <span className="text-xl font-bold tabular-nums">
                    {Math.round(performance.average)}%
                  </span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {performance.students} {performance.students === 1 ? 'student' : 'students'} with marked answers
                  </span>
                </p>
              )}
            </div>
          )}

          {activeQuestion && (
            <p className="mt-3 text-sm" aria-live="polite">
              <span className="font-semibold">Question open,</span>{' '}
              <span className="tabular-nums">{secondsRemaining}s</span> left
              <span className="mt-1 line-clamp-2 block text-muted-foreground">{activeQuestion.prompt}</span>
            </p>
          )}

          {status === 'prepared' && readinessFailed && (
            <p role="alert" className="mt-3 text-sm text-critical">
              Could not check whether the class is ready.{' '}
              <button type="button" className="font-semibold underline" onClick={() => void checkReadiness()}>
                Check again
              </button>
            </p>
          )}
          {status === 'prepared' && !readinessFailed && readiness && !readiness.ready && (
            <p className="mt-3 text-sm text-warning">
              {readiness.blockers[0]?.message ?? 'The class is not ready to start yet.'}
            </p>
          )}

          {status === 'active' && (
            <Link className="inline-block text-sm font-semibold underline" to="/lecturer/materials" target="_blank" rel="noopener" onClick={(event) => openInTeams(event, "Materials")}>
              Create, generate or review upcoming questions
            </Link>
          )}
          {status === 'prepared' && <LessonQuestionPlan key={sessionId} sessionId={sessionId} onSaved={() => void checkReadiness()} onPendingChange={setLessonPlanPending} />}

          {actionError && (
            <p role="alert" className="mt-3 text-sm text-critical">
              {actionError}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {status === 'prepared' && (
              <button
                type="button"
                className={buttonStyles()}
                disabled={busy || lessonPlanPending || readiness?.ready !== true}
                onClick={() => void act('start')}
              >
                <Play size={15} aria-hidden />
                {working === 'start' ? 'Starting…' : 'Start the class'}
              </button>
            )}
            {live &&
              (paused ? (
                <button type="button" className={buttonStyles({ intent: 'secondary' })} disabled={busy} onClick={() => void act('resume')}>
                  <Play size={15} aria-hidden />
                  {working === 'resume' ? 'Resuming…' : 'Resume'}
                </button>
              ) : (
                <button type="button" className={buttonStyles({ intent: 'secondary' })} disabled={busy} onClick={() => void act('pause')}>
                  <Pause size={15} aria-hidden />
                  {working === 'pause' ? 'Pausing…' : 'Pause'}
                </button>
              ))}
            {(live || status === 'prepared') && (
              <button type="button" className={buttonStyles({ intent: 'danger' })} disabled={busy} onClick={() => setConfirmingEnd(true)}>
                <Square size={14} aria-hidden />
                {status === 'prepared' ? 'Cancel' : working === 'end' ? 'Ending…' : 'End class'}
              </button>
            )}
          </div>

          {live && (
            <ManualQuestionTrigger
              sessionId={sessionId}
              enabled={connectionStatus === 'connected' && !paused && activeQuestion === null}
            />
          )}

          {(status === 'ended' || status === 'cancelled') && (
            <>
              <p className="mt-3 text-sm text-muted-foreground">This session is no longer running.</p>
              {status === 'ended' && (
                <a
                  href={`/lecturer/sessions/${encodeURIComponent(sessionId)}/results`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => openInTeams(event, 'Results')}
                  className={buttonStyles({ className: 'mt-3 w-full' })}
                >
                  See the results
                  <ExternalLink size={14} aria-hidden />
                </a>
              )}
            </>
          )}
        </section>

        <section aria-labelledby="panel-alerts" className="rounded-lg border border-border bg-card p-3">
          <h2 id="panel-alerts" className="font-bold">
            Alerts
          </h2>
          {sessionNotice && <p className="mt-2 text-sm text-warning">{sessionNotice.detail ?? sessionNotice.code}</p>}
          {alerts.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nothing needs you right now.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {alerts.slice(0, ALERTS_SHOWN).map((alert) => (
                <AlertRow
                  key={alert.alert_id}
                  alert={alert}
                  busy={acknowledging !== null}
                  acknowledging={acknowledging === alert.alert_id}
                  onAcknowledge={() => {
                    dismiss(alert.alert_id)
                    void acknowledge(alert.alert_id)
                  }}
                />
              ))}
            </ul>
          )}
          {alerts.length > ALERTS_SHOWN && (
            <p className="mt-2 text-xs text-muted-foreground">
              {alerts.length - ALERTS_SHOWN} more on the full dashboard.
            </p>
          )}
        </section>

        </div>

        <section className="space-y-4" aria-labelledby="teams-class-tools" hidden={!showTools}>
          <button type="button" className={buttonStyles({ intent: 'quiet' })}
            onClick={() => { movedView.current = true; setShowTools(false) }}>
            <ArrowLeft size={16} aria-hidden />
            Back to live class
          </button>
          <h2 id="teams-class-tools" ref={toolsHeading} tabIndex={-1} className="text-lg font-bold">Class tools</h2>
          {(live || status === 'prepared') && (
            <AiControlsPanel sessionId={sessionId} courseCode={details?.course_code} compact />
          )}
          {(live || status === 'prepared') && <TeamsUpdatesSection sessionId={sessionId} />}
          {live && <ShareToStageButton sessionId={sessionId} />}
          {live && (rooms.length > 0
            ? <RoomsPanel rooms={rooms} />
            : <Panel title="Breakout rooms">
                <p className="text-sm text-muted-foreground">Room activity appears when students join their assigned rooms.</p>
              </Panel>)}
          <nav aria-labelledby="panel-workspace" className="rounded-lg border border-border bg-card p-3">
            <h3 id="panel-workspace" className="font-bold">
              Your workspace
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">Opens over the meeting, so you stay in the call.</p>
            <ul className="mt-2 grid gap-1.5">
              {panelLinks(sessionId, status).map((link) => (
                <li key={link.path}>
                  <a
                    href={link.path}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => openInTeams(event, link.label)}
                    className={buttonStyles({ intent: 'secondary', className: 'w-full justify-between' })}
                  >
                    {link.label}
                    <ExternalLink size={14} aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </section>
      </div>

      <ConfirmDialog
        open={confirmingEnd}
        title={status === 'prepared' ? 'Cancel this session?' : 'End the class?'}
        confirmLabel={status === 'prepared' ? 'Cancel the session' : 'End the class'}
        cancelLabel={status === 'prepared' ? 'Keep it' : 'Keep teaching'}
        busy={working === 'end'}
        onCancel={() => setConfirmingEnd(false)}
        onConfirm={() => {
          void act('end').finally(() => setConfirmingEnd(false))
        }}
      >
        {status === 'prepared' ? (
          <p>It will not run, and students can no longer join it. This cannot be undone.</p>
        ) : (
          <p>Students are disconnected and no more questions are sent. Answers so far are kept for the report.</p>
        )}
      </ConfirmDialog>
    </main>
  )
}

/** In Teams, open a workspace link in a dialog over the meeting instead of a
 * browser, which would take the lecturer out of the call and usually ask
 * them to sign in again; elsewhere, let the link open its new tab. */
function openInTeams(event: MouseEvent<HTMLAnchorElement>, title: string) {
  const url = new URL(event.currentTarget.getAttribute('href') ?? '/', window.location.origin).toString()
  if (openInTeamsDialog(url, title)) event.preventDefault()
}

function AlertRow({
  alert,
  busy,
  acknowledging,
  onAcknowledge,
}: {
  alert: LiveAlert
  busy: boolean
  acknowledging: boolean
  onAcknowledge: () => void
}) {
  return (
    <li className="rounded-md border border-border p-2.5">
      <p className="text-xs font-semibold text-muted-foreground">{ALERT_KIND[alert.kind]}</p>
      <p className="mt-0.5 text-sm font-semibold">{alert.message}</p>
      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{alert.reason}</p>
      <button
        type="button"
        disabled={busy}
        onClick={onAcknowledge}
        className={buttonStyles({ intent: 'quiet', className: 'mt-1 -ml-3 px-3 py-1' })}
      >
        {acknowledging ? 'Acknowledging…' : 'Acknowledge'}
      </button>
    </li>
  )
}
