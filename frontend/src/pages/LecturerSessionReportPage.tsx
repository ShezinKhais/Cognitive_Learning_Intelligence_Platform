import { useEffect, useRef, useState } from 'react'
import { Download, FileText, RefreshCw } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { ApiError, clearAccessToken } from '../api'
import { buttonStyles } from '../components/ui/button'
import { ProblemState } from '../components/ui/ProblemState'
import {
  reportFailureMessage,
  reportIsReady,
  reportStatusLabel,
  type ReportJob,
  type ReportStudentPerformance,
  type ReportStudentPerformanceEntry,
  type ReportTopicDifficulty,
} from '../features/reports/sessionReports'
import { startReportPolling } from '../features/reports/reportPolling'
import {
  downloadSessionReportPdf,
  getSessionReport,
  requestSessionReport,
} from '../features/reports/sessionReportsApi'
import { getSession } from '../features/sessions/sessionsApi'
import CameraResults from '../features/sessions/CameraResults'

function dateLabel(value: string | null): string {
  if (!value) return 'Unavailable'

  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) return 'Unavailable'

  return new Date(parsed).toLocaleString()
}

function topicLevelLabel(topic: ReportTopicDifficulty): string {
  if (topic.level === 'easy') return 'Easy'
  if (topic.level === 'medium') return 'Medium'
  if (topic.level === 'hard') return 'Hard'
  return topic.score === null ? 'No marked answers' : 'Small sample'
}

function topicScoreLabel(score: number | null): string {
  if (score === null || !Number.isFinite(score)) {
    return 'Unavailable'
  }

  return score.toFixed(2)
}

export default function LecturerSessionReportPage() {
  const { sessionId } = useParams<{ sessionId: string }>()

  const sessionIdRef = useRef<string | undefined>(sessionId)
  sessionIdRef.current = sessionId

  const [job, setJob] = useState<ReportJob | null>(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [automaticPollingStopped, setAutomaticPollingStopped] =
    useState(false)

  const pollFailureCount = useRef(0)

  // A report can only be asked for a session that exists; a stale link
  // otherwise shows a Generate button that can only fail.
  const [missingSession, setMissingSession] = useState<string | null>(null)
  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    getSession(sessionId).catch((caught: unknown) => {
      if (!cancelled && caught instanceof ApiError && caught.status === 404) setMissingSession(sessionId)
    })
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const activeJob =
    job && job.session_id === sessionId ? job : null

  const pollingReportId = activeJob?.report_id
  const pollingSessionId = activeJob?.session_id
  const shouldPoll =
    !automaticPollingStopped &&
    (activeJob?.status === 'queued' || activeJob?.status === 'running')

  useEffect(() => {
    setJob(null)
    setError(null)
    setLoading(false)
    setDownloading(false)
    pollFailureCount.current = 0
    setAutomaticPollingStopped(false)
  }, [sessionId])

  useEffect(() => {
    if (!shouldPoll || !pollingReportId || !pollingSessionId) {
      return
    }

    return startReportPolling({
      reportId: pollingReportId,
      sessionId: pollingSessionId,
      currentSessionId: () => sessionIdRef.current,
      getFailures: () => pollFailureCount.current,
      setFailures: count => {
        pollFailureCount.current = count
      },
      fetchReport: getSessionReport,
      onJob: setJob,
      onError: setError,
      onStop: () => setAutomaticPollingStopped(true),
      onMissing: () => setJob(null),
      onUnauthenticated: () => {
        clearAccessToken()
        window.location.assign('/login')
      },
      setTimer: (callback, delayMs) =>
        window.setTimeout(callback, delayMs),
      clearTimer: timer => window.clearTimeout(timer),
    })
  }, [pollingReportId, pollingSessionId, shouldPoll])

  async function generateReport() {
    if (!sessionId) return

    const targetSessionId = sessionId

    setLoading(true)
    setError(null)
    pollFailureCount.current = 0
    setAutomaticPollingStopped(true)

    try {
      const requested = await requestSessionReport(targetSessionId)

      if (sessionIdRef.current !== targetSessionId) return

      setJob(requested)
      setAutomaticPollingStopped(false)
    } catch (caught: unknown) {
      if (sessionIdRef.current !== targetSessionId) return

      if (caught instanceof ApiError && caught.status === 401) {
        clearAccessToken()
        window.location.assign('/login')
        return
      }

      setError(
        caught instanceof ApiError
          ? caught.message
          : 'The session report could not be requested.',
      )
    } finally {
      if (sessionIdRef.current === targetSessionId) {
        setLoading(false)
      }
    }
  }

  // The report is what the lecturer came for, so it is asked for as soon as
  // the page opens rather than behind a button. Once per session shown: a
  // failure leaves Generate again for the lecturer to choose.
  const requestedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!sessionId || requestedFor.current === sessionId) return
    requestedFor.current = sessionId
    void generateReport()
    // generateReport reads the current session through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  async function refreshReport() {
    if (!activeJob || !sessionId) return

    const reportId = activeJob.report_id
    const targetSessionId = sessionId

    setLoading(true)
    setError(null)
    setAutomaticPollingStopped(true)
    pollFailureCount.current = 0

    try {
      const updated = await getSessionReport(reportId)

      if (sessionIdRef.current !== targetSessionId) return

      setJob(updated)
      setAutomaticPollingStopped(false)
    } catch (caught: unknown) {
      if (sessionIdRef.current !== targetSessionId) return

      if (caught instanceof ApiError && caught.status === 401) {
        clearAccessToken()
        window.location.assign('/login')
        return
      }

      if (caught instanceof ApiError && caught.status === 404) {
        setJob(null)
        setError(
          'This report is no longer available. It may have expired or the server may have restarted. Generate the report again.',
        )
        return
      }

      if (caught instanceof ApiError && caught.status === 403) {
        setError(
          `${caught.message} Automatic status checks remain stopped.`,
        )
        return
      }

      setError(
        caught instanceof ApiError
          ? `${caught.message} Automatic status checks remain stopped. Use Refresh to try again.`
          : 'The report status could not be refreshed. Automatic status checks remain stopped. Use Refresh to try again.',
      )
    } finally {
      if (sessionIdRef.current === targetSessionId) {
        setLoading(false)
      }
    }
  }

  async function downloadPdf() {
    if (!activeJob || !reportIsReady(activeJob) || !sessionId) {
      return
    }

    const reportId = activeJob.report_id
    const targetSessionId = sessionId

    setDownloading(true)
    setError(null)

    try {
      const download = await downloadSessionReportPdf(reportId)

      if (sessionIdRef.current !== targetSessionId) return

      const url = window.URL.createObjectURL(download.blob)
      const link = document.createElement('a')

      link.href = url
      link.download = download.filename

      document.body.appendChild(link)
      link.click()
      link.remove()

      window.URL.revokeObjectURL(url)
    } catch (caught: unknown) {
      if (sessionIdRef.current !== targetSessionId) return

      if (caught instanceof ApiError && caught.status === 401) {
        clearAccessToken()
        window.location.assign('/login')
        return
      }

      if (caught instanceof ApiError && caught.status === 404) {
        setJob(null)
        setError(
          'This report is no longer available. Generate it again before downloading a PDF.',
        )
        return
      }

      setError(
        caught instanceof ApiError
          ? caught.message
          : 'The PDF could not be downloaded.',
      )
    } finally {
      if (sessionIdRef.current === targetSessionId) {
        setDownloading(false)
      }
    }
  }

  const report = activeJob?.report ?? null

  const failure = activeJob
    ? reportFailureMessage(activeJob)
    : null

  const canGenerate =
    !activeJob || activeJob.status === 'failed'

  if (missingSession && missingSession === sessionId) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <ProblemState
          art="report-warning"
          title="This session was not found"
          action={
            <Link to="/lecturer/sessions" className={buttonStyles({ intent: 'secondary' })}>
              Back to sessions
            </Link>
          }
        >
          There is no report to make: the session may have been deleted, or the link is out of date.
        </ProblemState>
      </div>
    )
  }

  return (
    <div className="bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              C.L.I.P lecturer workspace
            </p>
            <h1 className="mt-1 text-xl font-bold text-card-foreground">
              Session Report
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {sessionId && <Link to={`/lecturer/sessions/${encodeURIComponent(sessionId)}/notes`} className={buttonStyles({ intent: 'secondary' })}>Discussion minutes</Link>}
            {sessionId && (
              <Link
                to={`/lecturer/sessions/${encodeURIComponent(sessionId)}/live`}
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
              >
                Live workspace
              </Link>
            )}
            <Link
              to="/lecturer/sessions"
              className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
            >
              Sessions
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <section className="rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-info/10 text-info">
                <FileText aria-hidden="true" size={22} />
              </div>

              <div>
                <h2 className="text-2xl font-semibold tracking-tight">
                  Staff session report
                </h2>

                <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                  Built from the session data stored by C.L.I.P.
                  Comprehension evidence is kept separate from engagement
                  evidence. Download it as a PDF to keep a copy.
                </p>

                <p className="mt-2 text-xs text-muted-foreground">
                  Session ID: {sessionId ?? 'Unavailable'}
                </p>
              </div>
            </div>

            {canGenerate && (
              <button
                type="button"
                disabled={!sessionId || loading}
                onClick={() => void generateReport()}
                className="rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading
                  ? 'Requesting...'
                  : activeJob?.status === 'failed'
                    ? 'Generate again'
                    : 'Generate report'}
              </button>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {activeJob && (
            <div className="mt-6 rounded-xl border border-border bg-background p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Report status
                  </p>

                  <p className="mt-1 text-lg font-semibold">
                    {reportStatusLabel(activeJob.status)}
                  </p>

                  <p className="mt-1 text-xs text-muted-foreground">
                    Requested: {dateLabel(activeJob.requested_at)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void refreshReport()}
                    className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw aria-hidden="true" size={15} />
                    {loading ? 'Refreshing...' : 'Refresh'}
                  </button>

                  <button
                    type="button"
                    disabled={!reportIsReady(activeJob) || downloading}
                    onClick={() => void downloadPdf()}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download aria-hidden="true" size={15} />
                    {downloading ? 'Downloading...' : 'Download PDF'}
                  </button>
                </div>
              </div>

              {(activeJob.status === 'queued' ||
                activeJob.status === 'running') && (
                <p
                  role="status"
                  className="mt-4 text-sm text-muted-foreground"
                >
                  {automaticPollingStopped
                    ? 'Automatic status checks are stopped. Use Refresh to check the report again.'
                    : 'The report is being generated. This page checks its status automatically. Temporary failures are retried with a bounded backoff.'}
                </p>
              )}

              {failure && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  {failure}
                </div>
              )}
            </div>
          )}
        </section>

        {report && (
          <>
            <section className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  {report.course_code}
                </p>

                <h2 className="mt-1 text-2xl font-semibold">
                  {report.title}
                </h2>

                <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-border bg-background p-4">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Status
                    </dt>
                    <dd className="mt-1 font-semibold capitalize">
                      {report.status}
                    </dd>
                  </div>

                  <div className="rounded-lg border border-border bg-background p-4">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Started
                    </dt>
                    <dd className="mt-1 text-sm font-medium">
                      {dateLabel(report.starts_at)}
                    </dd>
                  </div>

                  <div className="rounded-lg border border-border bg-background p-4">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Ended
                    </dt>
                    <dd className="mt-1 text-sm font-medium">
                      {dateLabel(report.ended_at)}
                    </dd>
                  </div>

                  <div className="rounded-lg border border-border bg-background p-4">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Generated
                    </dt>
                    <dd className="mt-1 text-sm font-medium">
                      {dateLabel(report.generated_at)}
                    </dd>
                  </div>
                </dl>
              </div>
            </section>

            <section className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <h2 className="text-lg font-semibold">Participation</h2>

              <p className="mt-1 text-sm text-muted-foreground">
                Stored session activity only. Missing information is not
                estimated.
              </p>

              <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-lg border border-border bg-background p-4">
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Students
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {report.participation.students}
                  </dd>
                </div>

                <div className="rounded-lg border border-border bg-background p-4">
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Questions
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {report.participation.questions_delivered}
                  </dd>
                </div>

                <div className="rounded-lg border border-border bg-background p-4">
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Answers
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {report.participation.answers}
                  </dd>
                </div>

                <div className="rounded-lg border border-border bg-background p-4">
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Missed
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {report.participation.missed_answers}
                  </dd>
                </div>

                <div className="rounded-lg border border-border bg-background p-4">
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                    Attention prompts
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {report.participation.attention_prompts}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <h2 className="text-lg font-semibold">
                Topic comprehension
              </h2>

              <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                Topic difficulty comes from stored comprehension results.
                Higher scores indicate more difficulty. Small samples show what the marked
                answers indicate without assigning a difficulty level. Engagement is shown separately.
              </p>

              {report.topics.length === 0 ? (
                <p className="mt-5 rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
                  No topic-level comprehension data is available for this
                  report.
                </p>
              ) : (
                <div className="mt-5 space-y-3">
                  {report.topics.map(topic => (
                    <article
                      key={topic.topic}
                      className="rounded-xl border border-border bg-background p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{topic.topic}</h3>

                          <p className="mt-1 text-sm text-muted-foreground">
                            {topic.answers} answers across{' '}
                            {topic.questions} questions
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-sm font-semibold">
                            {topicLevelLabel(topic)}
                          </p>

                          <p className="mt-1 text-xs text-muted-foreground">
                            {topic.level ? 'Difficulty score' : 'Observed score'}: {topicScoreLabel(topic.score)}
                          </p>
                        </div>
                      </div>

                      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div>
                          <dt className="text-xs text-muted-foreground">
                            Mastered
                          </dt>
                          <dd className="mt-1 font-semibold">
                            {topic.mastered}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs text-muted-foreground">
                            Partial
                          </dt>
                          <dd className="mt-1 font-semibold">
                            {topic.partial}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs text-muted-foreground">
                            Struggling
                          </dt>
                          <dd className="mt-1 font-semibold">
                            {topic.struggling}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs text-muted-foreground">
                            Uncertain
                          </dt>
                          <dd className="mt-1 font-semibold">
                            {topic.uncertain}
                          </dd>
                        </div>
                      </dl>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <h2 className="text-lg font-semibold">Camera results</h2>
              <p className="mt-1 mb-5 max-w-3xl text-sm leading-6 text-muted-foreground">
                Whether the camera worked in this session, read from the
                per-minute readings the class stored.
              </p>
              {report.camera ? (
                <CameraResults camera={report.camera} />
              ) : (
                <p className="rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
                  Camera results are shown once the session has ended.
                </p>
              )}
            </section>

            {report.students && (
              <StudentPerformanceSection groups={report.students} />
            )}

            <section className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <h2 className="text-lg font-semibold">
                Governance-aware alerts
              </h2>

              <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                These are stored session alerts and their authoritative
                explanations. They are not independently re-scored by
                the frontend.
              </p>

              {report.alerts.length === 0 ? (
                <p className="mt-5 rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
                  No stored alerts are included in this report.
                </p>
              ) : (
                <div className="mt-5 space-y-3">
                  {report.alerts.map(alert => (
                    <article
                      key={alert.alert_id}
                      className="rounded-xl border border-border bg-background p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {alert.kind}
                          </p>

                          <h3 className="mt-1 font-semibold">
                            {alert.message}
                          </h3>
                        </div>

                        <span className="rounded-full border border-border px-3 py-1 text-xs font-medium">
                          {alert.status}
                        </span>
                      </div>

                      <p className="mt-3 text-sm">{alert.reason}</p>

                      <div className="mt-4 rounded-lg bg-muted/40 p-3">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Explanation
                        </p>
                        <p className="mt-1 text-sm">
                          {alert.explanation}
                        </p>
                      </div>

                      <div className="mt-3 rounded-lg bg-muted/40 p-3">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Recommendation
                        </p>
                        <p className="mt-1 text-sm">
                          {alert.recommendation}
                        </p>
                      </div>

                      <p className="mt-3 text-xs text-muted-foreground">
                        Raised: {dateLabel(alert.raised_at)}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}

function StudentPerformanceSection({ groups }: { groups: ReportStudentPerformance }) {
  const percent = (ratio: number) => `${Math.round(ratio * 100)}%`
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <h2 className="text-lg font-semibold">Highest and lowest performing students</h2>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
        From each student's marked answers only, never from engagement or the
        camera. A prompt to check in with a student, not a grade.
      </p>

      {groups.students === 0 ? (
        <p className="mt-5 rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
          No student answered in this session.
        </p>
      ) : (
        <>
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <StudentGroup
              title="High performing"
              tone="text-success"
              entries={groups.high}
              empty={`No student got ${percent(groups.high_from)} or more right.`}
            />
            <StudentGroup
              title="May need support"
              tone="text-critical"
              entries={groups.low}
              empty={`No student got less than ${percent(groups.low_below)} right.`}
            />
          </div>
          {groups.too_few > 0 && (
            <p className="mt-4 text-sm text-muted-foreground">
              {groups.too_few} {groups.too_few === 1 ? 'student had' : 'students had'} fewer
              than {groups.min_marked} marked answers, so{' '}
              {groups.too_few === 1 ? 'is' : 'are'} not placed in either group.
            </p>
          )}
        </>
      )}
    </section>
  )
}

function StudentGroup({
  title,
  tone,
  entries,
  empty,
}: {
  title: string
  tone: string
  entries: ReportStudentPerformanceEntry[]
  empty: string
}) {
  return (
    <article className="rounded-xl border border-border bg-background p-4">
      <h3 className={`font-semibold ${tone}`}>{title}</h3>
      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ol className="mt-2 divide-y divide-border">
          {entries.map(entry => (
            <li key={entry.student_id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
              <span className="font-semibold">{entry.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {entry.correct} of {entry.marked} right ({Math.round(entry.score * 100)}%)
                {entry.missed > 0 && `, ${entry.missed} missed`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </article>
  )
}
