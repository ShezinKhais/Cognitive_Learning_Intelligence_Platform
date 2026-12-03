import { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { buttonStyles } from '../components/ui/button'
import { PageBody, PageHeader, Panel, Tag } from '../components/ui/primitives'
import { ProblemState } from '../components/ui/ProblemState'
import { problemArt, problemOf, isNotFound, type Problem } from '../components/ui/problem'
import { difficultyLabel, type TopicDifficulty } from '../features/intelligence/topicRecovery'
import { getSessionTopics } from '../features/intelligence/topicRecoveryApi'
import SessionStrip, { StripLegend } from '../features/sessions/SessionStrip'
import { formatWhen, statusLabel, statusTone } from '../features/sessions/format'
import { DownloadResults, PerformanceSummary, QuestionTable, StudentTable } from '../features/sessions/SessionBreakdown'
import {
  getBreakdown,
  getCameraSummary,
  getSession,
  listAllResponses,
  type SessionBreakdown,
  type SessionResponse,
  type SessionSummary,
} from '../features/sessions/sessionsApi'
import { stripFromDeliveries } from '../features/sessions/strip'
import { SessionAttendancePanel } from '../features/courses/Attendance'
import CameraResults from '../features/sessions/CameraResults'
import { cameraResultsReady, type CameraSummary } from '../features/sessions/camera'


export default function SessionReportPage() {
  const { sessionId = '' } = useParams()
  return <SessionResults key={sessionId} sessionId={sessionId} />
}

function SessionResults({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<SessionSummary | null>(null)
  const [responses, setResponses] = useState<SessionResponse[] | null>(null)
  const [topics, setTopics] = useState<TopicDifficulty[] | null>(null)
  const [breakdown, setBreakdown] = useState<SessionBreakdown | null>()
  const [breakdownAttempt, setBreakdownAttempt] = useState(0)
  const [camera, setCamera] = useState<CameraSummary | null>(null)
  const [error, setError] = useState<Problem | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([getSession(sessionId), listAllResponses(sessionId), getSessionTopics(sessionId).catch(() => [])])
      .then(([found, answers, hardest]) => {
        if (cancelled) return
        setSession(found)
        setResponses(answers)
        setTopics(hardest)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(problemOf(caught, 'This session could not be loaded.'))
      })
    // The camera summary is extra detail: the page works without it.
    getCameraSummary(sessionId).then((found) => !cancelled && setCamera(found), () => {})
    return () => {
      cancelled = true
    }
  }, [sessionId])

  useEffect(() => {
    let current = true
    getBreakdown(sessionId).then(
      (found) => current && setBreakdown(found),
      () => current && setBreakdown(null),
    )
    return () => { current = false }
  }, [sessionId, breakdownAttempt])

  if (error) {
    return (
      <PageBody>
        <ProblemState
          art={problemArt(error.cause)}
          title={isNotFound(error) ? 'This session was not found' : 'This session could not be loaded'}
          retry={isNotFound(error) ? undefined : () => window.location.reload()}
          action={<Link to="/lecturer/sessions" className={buttonStyles({ intent: 'secondary' })}>Back to sessions</Link>}
        >
          {isNotFound(error) ? 'It may have been deleted, or the link is out of date.' : error.message}
        </ProblemState>
      </PageBody>
    )
  }
  if (!session || !responses || !topics) {
    return <PageBody><p role="status" className="text-muted-foreground">Loading the session…</p></PageBody>
  }

  const strip = breakdown ? stripFromDeliveries(breakdown.questions) : []
  const delivered = breakdown?.questions.length ?? session.questions_delivered
  const marked = responses.filter((r) => r.is_correct !== null)
  const right = marked.filter((r) => r.is_correct).length

  return (
    <>
      <PageHeader
        title={session.title}
        tabTitle={`Results, ${session.title}`}
        back={{ to: '/lecturer/sessions', label: 'Sessions' }}
        description={`${session.course_code}, ${formatWhen(session.ended_at ?? session.starts_at)}`}
        actions={
          <>
            {session.status === 'active' && (
              <Link to={`/lecturer/sessions/${session.id}/live`} className={buttonStyles({ intent: 'secondary' })}>
                Open live view
              </Link>
            )}
            {responses.length > 0 && <DownloadResults sessionId={session.id} title={session.title} />}
            <Link to={`/lecturer/sessions/${session.id}/report`} className={buttonStyles()}>
              <FileText size={16} aria-hidden />
              Session report
            </Link>
          </>
        }
      >
        <div className="mt-3">
          <Tag tone={statusTone(session)}>{statusLabel(session)}</Tag>
        </div>
      </PageHeader>
      <PageBody>
        <Panel title="How the class answered" className="mb-6">
          {delivered === 0 && <p className="mb-3 text-muted-foreground">No checkpoints were delivered in this session.</p>}
          <div className="flex flex-wrap items-end justify-between gap-6">
            {strip.length > 0 && (
              <div>
                <SessionStrip questions={strip} />
                <div className="mt-3">
                  <StripLegend />
                </div>
              </div>
            )}
            <dl className="grid grid-cols-3 gap-6 text-right">
              <Figure label="Questions delivered" value={delivered} />
              <Figure label="Answers" value={responses.length} />
              <Figure label="Right" value={marked.length ? `${Math.round((right / marked.length) * 100)}%` : 'None marked'} />
            </dl>
          </div>
          {breakdown === null && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-critical">Question details could not be loaded.</p>
              <button type="button" className={buttonStyles({ intent: 'secondary' })} onClick={() => {
                setBreakdown(undefined)
                setBreakdownAttempt((count) => count + 1)
              }}>Retry question details</button>
            </div>
          )}
        </Panel>

        {(camera || !cameraResultsReady(session.status)) && (
          <Panel
            title="Camera results"
            description="Whether the camera worked in this session, for the class as a whole."
            className="mb-6"
          >
            {camera ? (
              <CameraResults camera={camera} />
            ) : (
              <p className="text-muted-foreground">Camera results are shown once the session has ended.</p>
            )}
          </Panel>
        )}

        {breakdown && (
          <>
            <Panel title="Question by question" description="In the order they were asked. The right answer is in green." className="mb-6">
              <QuestionTable questions={breakdown.questions} />
            </Panel>
            <Panel
              title="Highest and lowest performing students"
              description="From each student's marked answers. Use it to see who to check in with, not as a grade."
              className="mb-6"
            >
              <PerformanceSummary students={breakdown.students} />
            </Panel>
            <Panel title="Students" description="Everyone who answered or missed a question." className="mb-6">
              <StudentTable students={breakdown.students} />
            </Panel>
          </>
        )}
        <SessionAttendancePanel sessionId={session.id} />

        <Panel title="Topics" description="Hardest first, from how each answer was marked.">
          <TopicTable topics={topics} />
        </Panel>
      </PageBody>
    </>
  )
}

function Figure({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-bold">{value}</dd>
    </div>
  )
}

function TopicTable({ topics }: { topics: TopicDifficulty[] }) {
  if (topics.length === 0) return <p className="text-muted-foreground">No topic has marked answers yet.</p>
  return (
    <ul className="divide-y divide-border">
      {topics.map((topic) => {
        const total = topic.mastered + topic.partial + topic.struggling
        const pct = (n: number) => `${total ? (n / total) * 100 : 0}%`
        return (
          <li key={topic.topic} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{topic.topic}</span>
              <span className="text-sm text-muted-foreground">{difficultyLabel(topic.level)}</span>
            </div>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
              <span className="bg-success" style={{ width: pct(topic.mastered) }} />
              <span className="bg-warning" style={{ width: pct(topic.partial) }} />
              <span className="bg-critical" style={{ width: pct(topic.struggling) }} />
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {topic.mastered} mastered, {topic.partial} partly, {topic.struggling} struggling
              {topic.uncertain > 0 && `, ${topic.uncertain} uncertain`}
            </p>
          </li>
        )
      })}
    </ul>
  )
}
