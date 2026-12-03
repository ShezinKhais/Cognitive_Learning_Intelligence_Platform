import { InteractiveCheckpointAnswer } from '../features/student/InteractiveCheckpointAnswer'
import { completeAnswer } from '../features/student/interactiveAnswer'
import DiscussionPanel from '../features/discussion/DiscussionPanel'
import { liveAssistantVisible } from '../features/student/liveAssistantVisibility'

import {
  CheckCircle2,
  Clock3,
  MessagesSquare,
  ArrowLeft,
  Paperclip,
  RefreshCw,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { buttonStyles } from '../components/ui/button'
import SegmentedTabs from '../components/ui/SegmentedTabs'
import { BackLink } from '../components/ui/primitives'
import { useDocumentTitle } from '../components/ui/useDocumentTitle'
import {
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  Link,
  useParams,
} from 'react-router'

import { useReviewResource } from '../features/review/useReviewResource'
import { SocraticChatPanel } from '../features/chat/SocraticChatPanel'
import { remainingResponseSeconds } from '../features/student/liveSessionState'
import type {
  CheckpointState,
  LiveConnectionStatus,
} from '../features/student/liveSessionTypes'
import { sourcePlace } from '../features/student/liveSessionTypes'
import type { StudentSession } from '../features/student/types'
import ParticipationGauge from '../features/student/ParticipationGauge'
import ClipFrame, { Reveal } from '../features/student/ClipFrame'
import AssignedRoom from '../features/student/AssignedRoom'
import RoomConfirm from '../features/student/RoomConfirm'
import { useLiveSession } from '../features/student/useLiveSession'
import { AttentionControls } from '../features/attention/AttentionControls'
import { markLookingAtScreen } from '../features/attention/localSensors'
import { useTeams } from '../teams/TeamsProvider'
import { closeTeamsDialog } from '../teams/teamsClient'

const SOCRATIC_CHAT_ENABLED =
  import.meta.env.VITE_SOCRATIC_CHAT_ENABLED === 'true'
const LOCAL_ATTENTION_ENABLED =
  import.meta.env.VITE_LOCAL_ATTENTION_ENABLED === 'true'

export default function StudentLiveSessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  // The workspace list may predate this class or show only its first page.
  // Revalidate the direct link with the existing membership-checked endpoint.
  const { data: session, error, status, retry } = useReviewResource<StudentSession>(
    `/sessions/${encodeURIComponent(sessionId ?? '')}`,
  )

  if (!session && !error && sessionId) {
    return (
      <div className="grid place-items-center bg-background p-6" role="status">
        <p className="text-sm text-muted-foreground">Finding your class…</p>
      </div>
    )
  }

  if (!sessionId || error || !session) {
    const unavailable = !sessionId || status === 403 || status === 404
    return (
      <div className="grid place-items-center bg-background p-6">
        <section className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
          <h1 className="text-xl font-semibold">
            {unavailable ? 'Session unavailable' : 'Could not check this session'}
          </h1>
          <p role={unavailable ? undefined : 'alert'} className="mt-2 text-sm text-muted-foreground">
            {unavailable
              ? 'This session is unavailable to your student account. Return to sessions to choose a class.'
              : 'C.L.I.P could not reach your class. Try again when your connection is available.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {!unavailable && <button type="button" className={buttonStyles()} onClick={retry}>Try again</button>}
            <Link to="/student" className={buttonStyles({ intent: 'secondary' })}>Return to sessions</Link>
          </div>
        </section>
      </div>
    )
  }

  return <LiveSessionPanel key={session.id} session={session} />
}

export function LiveSessionPanel({
  session,
  compact = false,
  dialog = false,
  onFinished,
  clip = false,
}: {
  session: StudentSession
  compact?: boolean
  /** Told once the live socket says this class ended or was cancelled, so a
   * Teams panel can look for the next class linked to the meeting. */
  onFinished?: (sessionId: string) => void
  /** Shown in the checkpoint pop-up over a Teams meeting: the question only,
   * with no camera controls, tutor or notes, and a way back to the lecture. */
  dialog?: boolean
  /** The Teams side panel: a slimmer layout that unfolds in from a paperclip. */
  clip?: boolean
}) {
  const [activeView, setActiveView] = useState<'class' | 'chat'>('class')
  const [dismissedMissedQuestionId, setDismissedMissedQuestionId] = useState<string>()
  const [reviewQuestionId, setReviewQuestionId] = useState<string | undefined>()
  const tabs = useRef<HTMLDivElement>(null)
  const checkpointSection = useRef<HTMLElement>(null)
  const returningToClass = useRef(false)
  useEffect(() => {
    if (activeView === 'class') setReviewQuestionId(undefined)
    if (activeView === 'class' && returningToClass.current) {
      returningToClass.current = false
      const selectedTab = tabs.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
      const target = selectedTab ?? checkpointSection.current
      target?.focus({ preventScroll: true })
    }
  }, [activeView])
  const teams = useTeams()
  const {
    state,
    serverClockOffsetMs,
    selectOption,
    setFreeText,
    submitAnswer,
    acknowledgePrompt,
    clearError,
    sendAttention,
    attentionConsentRejected,
    confirmRoom,
  } = useLiveSession(session.id, session.status, session.paused ?? false, clip && !dialog, dialog)

  const dialogQuery = dialog ? new URLSearchParams(window.location.search) : null
  const dialogQuestion = dialogQuery?.get('questionId')
  const shown = state.checkpoint
  const completed = state.completedCheckpoint
  const visibleCompleted = completed?.phase === 'missed' &&
    completed.question.question_id === dismissedMissedQuestionId ? null : completed
  const dismissMissed = () => setDismissedMissedQuestionId(completed?.question.question_id)
  const dialogAnswered = Boolean(
    (shown?.phase === 'submitted' && (!dialogQuestion || shown.question.question_id === dialogQuestion)) ||
    (completed?.phase === 'submitted' && (!dialogQuestion || completed.question.question_id === dialogQuestion)),
  )
  const targetCheckpoint = shown &&
    (!dialogQuestion || shown.question.question_id === dialogQuestion)
      ? shown : null
  const [dialogOpenedAt] = useState(() => Date.now())
  const dialogClosed = Boolean(
    (shown?.closed && (!dialogQuestion || shown.question.question_id === dialogQuestion)) ||
    (completed?.closed && (!dialogQuestion || completed.question.question_id === dialogQuestion)) ||
    state.sessionStatus === 'ended' || state.sessionStatus === 'cancelled',
  )
  const [dialogCloseFailed, setDialogCloseFailed] = useState(false)
  useEffect(() => {
    if (!dialog || (!dialogAnswered && !dialogClosed)) return
    const timer = window.setTimeout(() => {
      if (!closeTeamsDialog()) setDialogCloseFailed(true)
    }, dialogAnswered ? 8000 : 0)
    return () => window.clearTimeout(timer)
  }, [dialog, dialogAnswered, dialogClosed])

  const now = useCurrentTime(
    Boolean(dialog || state.checkpoint || state.attentionPrompt),
  )

  // A missing close event must not trap the student.
  // Prefer the server deadline, with a recovery grace period.
  const targetDeadline = Date.parse(
    targetCheckpoint?.question.closes_at ?? '',
  )
  const dialogRecoveryExpired = dialog && !dialogAnswered && (
    Number.isFinite(targetDeadline)
      ? now + serverClockOffsetMs >= targetDeadline + 30000
      : now >= dialogOpenedAt + 90000
  )

  useEffect(() => {
    if (!dialogRecoveryExpired || dialogClosed) return
    if (!closeTeamsDialog()) setDialogCloseFailed(true)
  }, [dialogRecoveryExpired, dialogClosed])

  useDocumentTitle(compact ? undefined : session.title)

  const finished =
    state.sessionStatus === 'ended' ||
    state.sessionStatus === 'cancelled'
  useEffect(() => {
    if (finished) onFinished?.(session.id)
  }, [finished, onFinished, session.id])
  // The learning assistant is offered while the class runs, unless the
  // lecturer has turned it off for this class.
  const assistant = state.hasSessionState && liveAssistantVisible(
    SOCRATIC_CHAT_ENABLED,
    state.ai.learning_assistant,
    state.sessionStatus,
    dialog,
  )
  // Back to the class view when the lecturer turns the assistant off, so
  // turning it on again does not open on an empty tab.
  useEffect(() => {
    if (!assistant) setActiveView('class')
  }, [assistant])

  const secondsRemaining = state.checkpoint
    ? remainingResponseSeconds(
        state.checkpoint.question.closes_at,
        now + serverClockOffsetMs,
      )
    : 0

  // The server's count arrives with the session state, which can lag a
  // question sent by hand. The student has at least seen what they answered
  // and what is open now, so the dial never reads 0 beside a question.
  const delivered = Math.max(
    state.questionsDelivered,
    state.answeredIds.length + (state.checkpoint ? 1 : 0),
  )

  const compactMcq = (clip || dialog) && Boolean(
    targetCheckpoint?.question.options?.length && !targetCheckpoint.question.interaction,
  )
  const focusedCheckpoint = compactMcq && (!assistant || activeView === 'class')

  const panel = (
    <div className={`bg-background ${focusedCheckpoint ? 'p-2' : clip ? 'px-3 py-3' : `px-4 py-5 ${compact ? '' : 'sm:px-6 sm:py-8'}`}`}>
      <div className={`mx-auto ${compact ? 'max-w-xl' : 'max-w-4xl'}`}>
        {!focusedCheckpoint && <Reveal index={0} enabled={clip}>
        <header
          className={
            clip
              ? 'rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card-hover)]'
              : 'rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6'
          }
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              {!compact && (
                <BackLink to="/student">My sessions</BackLink>
              )}

              <p className={`${compact ? '' : 'mt-4'} text-sm font-semibold text-info`}>
                {session.course_code}
              </p>

              <h1 className={clip ? 'mt-0.5 text-lg font-bold leading-tight' : 'mt-1 text-2xl font-bold sm:text-3xl'}>
                {session.title}
              </h1>
            </div>

            {!teams.context && !finished && session.teams_join_url && (
              <a
                href={session.teams_join_url}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonStyles({ intent: 'secondary' })}
              >
                <Video aria-hidden="true" size={16} />
                Join Teams call
              </a>
            )}

            {clip && (
              <span
                aria-hidden
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-background text-primary"
              >
                <motion.span
                  className="inline-flex"
                  initial={{ rotate: -55, x: 12, opacity: 0 }}
                  animate={{ rotate: 0, x: 0, opacity: 1 }}
                  transition={{ delay: 0.1, type: 'spring', stiffness: 220, damping: 14 }}
                >
                  <Paperclip size={17} />
                </motion.span>
              </span>
            )}
          </div>

          {!dialog && (<div className={`${clip ? 'mt-3 items-center pt-3' : 'mt-5 pt-4'} flex flex-wrap gap-x-6 gap-y-2 border-t border-border text-sm text-muted-foreground`}>
            {!finished && (
              <span className="inline-flex items-center gap-2">
                <Users aria-hidden="true" size={17} />
                {state.participantCount} connected
              </span>
            )}

            <span>
              Session:{' '}
              <strong className="font-medium text-foreground">
                {sessionStateLabel(state.sessionStatus, state.paused)}
              </strong>
            </span>

            <span className="ml-auto">
              <ParticipationGauge answered={state.answeredIds.length} delivered={delivered} compact={clip} />
            </span>
          </div>)}
          {dialog ? null : state.sessionStatus === 'active' && state.assignedRoom ? (
            <AssignedRoom label={state.assignedRoom.label} />
          ) : state.sessionStatus === 'active' && !compact && (
            <RoomConfirm onConfirm={confirmRoom} serverError={state.error}
              enabled={state.connection === 'connected' && !state.paused} />
          )}
        </header>
        </Reveal>}

        {!finished && <ConnectionNotice status={state.connection} />}
        {clip && !dialog && LOCAL_ATTENTION_ENABLED && !finished && !focusedCheckpoint && (
          <p className="mt-3 text-xs text-muted-foreground">
            Optional sensing is off in this compact panel. Use the main app to manage camera and microphone indicators.
          </p>
        )}

        {LOCAL_ATTENTION_ENABLED && !dialog && !clip && teams.context?.mobile && (
          <p className="mt-5 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
            Teams on a phone does not let apps use the camera or microphone, so the optional indicators are off
            here. Checkpoints and the tutor work as usual. Join from Teams on a computer to use them.
          </p>
        )}
        {LOCAL_ATTENTION_ENABLED && !dialog && !clip && !teams.context?.mobile && (state.ai.engagement_estimates ? (
          <AttentionControls key={`attention-${session.id}`} onSignal={sendAttention}
            consentRejected={attentionConsentRejected}
            enabled={state.connection === 'connected' && state.sessionStatus === 'active' && !state.paused} />
        ) : !finished && !clip && (
          // Unmounting the controls stops the camera and microphone at once.
          <p className="mt-5 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            Your lecturer has turned the camera and microphone indicators off for this class.
          </p>
        ))}

        {assistant && !dialog && !focusedCheckpoint && (
          <Reveal index={1} enabled={clip}>
          <div ref={tabs}>
          <SegmentedTabs
            label="Student session tools"
            value={activeView}
            onChange={setActiveView}
            stretch
            className="mt-5 rounded-xl"
            segments={[
              { key: 'class', label: 'Live class' },
              {
                key: 'chat',
                label: (
                  <>
                    <MessagesSquare aria-hidden="true" size={17} />
                    Learning assistant
                  </>
                ),
              },
            ]}
          />
          </div>
          </Reveal>
        )}

        {state.error && !finished && state.connection !== 'forbidden' && (
          <div
            role="alert"
            className="mt-4 flex items-start justify-between gap-4 rounded-xl border border-critical/30 bg-card p-4 text-sm"
          >
            <div>
              <p className="font-semibold text-critical">
                Live session error
              </p>

              <p className="mt-1 text-muted-foreground">
                {state.error.detail ?? state.error.code}
              </p>
            </div>

            <button
              type="button"
              onClick={clearError}
              className="rounded-md px-2 py-1 font-medium text-muted-foreground hover:bg-muted"
            >
              Dismiss
            </button>
          </div>
        )}

        {assistant && !dialog && activeView === 'chat' && !finished && shown &&
          !shown.closed && secondsRemaining > 0 && (
            <div className="sticky top-2 z-20 mt-4 flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-card p-2 shadow-[var(--shadow-card)]">
              <p role="status" className="text-sm font-semibold">New checkpoint</p>
              <button
                type="button"
                className={buttonStyles({ intent: 'secondary' })}
                onClick={() => {
                  returningToClass.current = true
                  setActiveView('class')
                }}
              >
                Open question
              </button>
            </div>
          )}
        <Reveal index={2} enabled={clip}>
        <section
          ref={checkpointSection}
          tabIndex={-1}
          className={focusedCheckpoint ? '' : 'mt-5'}
          aria-live="polite"
              hidden={!dialog && assistant && activeView !== 'class'}
        >
          {/* Terminal session state must remain visible even when feedback is
              retained. Otherwise the last checkpoint hides the review link. */}
          {finished && (
            <WaitingCard
              sessionId={session.id}
              sessionStatus={state.sessionStatus}
              paused={state.paused}
            />
          )}
          {finished ? (
            visibleCompleted && (
              <div className="mt-5">
                <CompletedCheckpointCard
                  checkpoint={visibleCompleted}
                  onDismissMissed={dismissMissed}
                  awaitingNext={false}
                  reviewAvailable={state.sessionStatus === 'ended'}
                />
              </div>
            )
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={state.checkpoint ? `ask-${state.checkpoint.question.question_id}` : visibleCompleted ? 'done' : 'wait'}
                initial={{ opacity: 0, y: -14, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, transition: { duration: 0.15 } }}
                transition={{ type: 'spring', stiffness: 300, damping: 28 }}
              >
                {state.checkpoint && (!dialogQuestion || state.checkpoint.question.question_id === dialogQuestion) ? (
                  <CheckpointCard
                    checkpoint={state.checkpoint}
                    secondsRemaining={secondsRemaining}
                    serverAuthoritative={dialog}
                    quickChoice={compactMcq}
                    connected={state.connection === 'connected'}
                    onSelectOption={selectOption}
                    onSetFreeText={setFreeText}
                    onSubmit={submitAnswer}
                  />
                ) : visibleCompleted ? (
                  <>
                    <CompletedCheckpointCard
                      checkpoint={visibleCompleted}
                      onDismissMissed={dismissMissed}
                      awaitingNext
                      reviewAvailable={false}
                    />
                    {assistant && !dialog && visibleCompleted.feedback?.correct === false && (
                      <button type="button" className={buttonStyles({ intent: 'secondary', className: 'mt-3' })}
                        onClick={() => {
                          setReviewQuestionId(visibleCompleted?.question.question_id)
                          setActiveView('chat')
                        }}>
                        Review this answer with the tutor
                      </button>
                    )}
                  </>
                ) : (
                  <WaitingCard
                    sessionId={session.id}
                    sessionStatus={state.sessionStatus}
                    paused={state.paused}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </section>
        </Reveal>
        {focusedCheckpoint && assistant && (
          <button type="button" className={buttonStyles({ intent: 'quiet', className: 'mt-1' })}
            onClick={() => setActiveView('chat')}>
            <MessagesSquare aria-hidden="true" size={16} />
            Learning assistant
          </button>
        )}

        {!dialog && (
          <div hidden={focusedCheckpoint || (assistant && activeView === 'chat')}>
            <DiscussionPanel
              key={`discussion-${session.id}`}
              sessionId={session.id}
              chatEnabled={assistant}
            />
          </div>
        )}
        {dialogCloseFailed && (
          <p role="status" className="mt-3 text-sm">Use the Teams close button to return to the lecture.</p>
        )}
        {dialog &&
          (dialogCloseFailed ||
            dialogRecoveryExpired ||
            state.connection !== 'connected' ||
            !state.checkpoint ||
            secondsRemaining <= 0 ||
            !['answering', 'submitting', 'rejected'].includes(state.checkpoint.phase)) && (
          <button
            type="button"
            className={`${buttonStyles()} mt-5 w-full`}
            onClick={() => {
              if (!closeTeamsDialog()) window.history.back()
            }}
          >
            Back to the lecture
          </button>
        )}

        {assistant && !dialog && (
          <div className="clip-view-enter mt-5" hidden={activeView !== 'chat'}>
            {compact && (
              <button type="button" className={buttonStyles({ intent: 'quiet', className: 'mb-2' })}
                onClick={() => {
                  returningToClass.current = true
                  setActiveView('class')
                }}
              >
                <ArrowLeft size={16} aria-hidden />
                Back to live class
              </button>
            )}
            <SocraticChatPanel
              key={session.id}
              sessionId={session.id}
              compact={compact}
              liveCheckpointReview
              checkpointQuestionId={reviewQuestionId}
            />
          </div>
        )}
        {compact && !focusedCheckpoint && (
          <footer className="mt-6 flex justify-center gap-4 text-xs text-muted-foreground">
            <Link to="/privacy" className="underline underline-offset-2">Privacy notice</Link>
            <Link to="/terms" className="underline underline-offset-2">Terms of use</Link>
          </footer>
        )}
      </div>

      {state.attentionPrompt &&
        Date.parse(state.attentionPrompt.expires_at) > now && (
          <aside
            role="alertdialog"
            aria-labelledby="attention-prompt-title"
            aria-describedby="attention-prompt-message"
            className="fixed inset-x-4 bottom-4 z-20 mx-auto max-w-md rounded-xl border-2 border-warning bg-card p-5 shadow-2xl"
          >
            <p className="text-xs font-semibold text-warning">
              Private check-in
            </p>

            <h2
              id="attention-prompt-title"
              className="mt-1 text-lg font-semibold"
            >
              Are you still with us?
            </h2>

            <p
              id="attention-prompt-message"
              className="mt-2 text-sm text-muted-foreground"
            >
              {state.attentionPrompt.message}
            </p>

            <p className="mt-2 text-xs text-muted-foreground">
              Only you can see this prompt.
            </p>

            <div className="mt-4 flex gap-3">
              <button
                type="button"
                onClick={() => acknowledgePrompt(false)}
                className="flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                I’m here
              </button>

              <button
                type="button"
                onClick={() => acknowledgePrompt(true)}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium"
              >
                Dismiss
              </button>
            </div>
          </aside>
        )}
    </div>
  )

  return clip ? <ClipFrame>{panel}</ClipFrame> : panel
}

function CompletedCheckpointCard({
  checkpoint,
  onDismissMissed,
  awaitingNext,
  reviewAvailable,
}: {
  checkpoint: CheckpointState
  onDismissMissed: () => void
  awaitingNext: boolean
  reviewAvailable: boolean
}) {
  return (
    <article className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-7">
      <CheckpointOutcome checkpoint={checkpoint} onDismissMissed={onDismissMissed} finished={!awaitingNext} reviewAvailable={reviewAvailable} />

      {awaitingNext && (
        <p className="mt-4 text-sm text-muted-foreground">
          Stay on this page. The lecturer’s next question will appear
          automatically.
        </p>
      )}
    </article>
  )
}

function CheckpointCard({
  checkpoint,
  secondsRemaining,
  serverAuthoritative = false,
  quickChoice = false,
  connected,
  onSelectOption,
  onSetFreeText,
  onSubmit,
}: {
  checkpoint: CheckpointState
  secondsRemaining: number
  serverAuthoritative?: boolean
  quickChoice?: boolean
  connected: boolean
  onSelectOption: (option: number) => void
  onSetFreeText: (value: string) => void
  onSubmit: (option?: number) => boolean
}) {
  const { question } = checkpoint

  const editable =
    connected &&
    (serverAuthoritative || secondsRemaining > 0) &&
    !checkpoint.closed &&
    (
      checkpoint.phase === 'answering' ||
      checkpoint.phase === 'rejected'
    )

  const hasOptions = Boolean(question.options?.length)

  const answerPresent = question.interaction
    ? completeAnswer(question.interaction, checkpoint.freeText) !== null
    : hasOptions
    ? checkpoint.selectedOption !== null
    : checkpoint.freeText.trim().length > 0

  const progress = Math.max(
    0,
    Math.min(
      100,
      (secondsRemaining / question.window_seconds) * 100,
    ),
  )

  return (
    <article className="overflow-hidden rounded-lg border-2 border-primary/40 bg-card shadow-[var(--shadow-card-hover)]">
      <div className={`flex flex-wrap items-center justify-between gap-2 border-b border-border ${quickChoice ? 'px-3 py-1.5' : 'px-5 py-4 sm:px-7'}`}>
        <div>
          <p className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
            <span aria-hidden className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
            </span>
            Live checkpoint
          </p>

          {question.source_slide !== null && (
            <p className={quickChoice ? 'sr-only' : 'mt-1 text-xs text-muted-foreground'}>
              Based on {sourcePlace(question.source_label, question.source_slide).toLowerCase()}
            </p>
          )}
        </div>

        <div
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${
            secondsRemaining <= 5
              ? 'bg-critical/10 text-critical'
              : 'bg-secondary text-secondary-foreground'
          }`}
          aria-hidden="true"
        >
          <Clock3 aria-hidden="true" size={16} />
          {secondsRemaining}s
        </div>
        <span className="sr-only" role="timer" aria-live="polite" aria-atomic="true">
          {secondsRemaining <= 0 ? 'Time is up.' : secondsRemaining <= 5 ? '5 seconds left.' : secondsRemaining <= 10 ? '10 seconds left.' : ''}
        </span>
      </div>

      <div
        className="h-1.5 bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={question.window_seconds}
        aria-valuenow={secondsRemaining}
        aria-label="Response time remaining"
      >
        {/* Glides between ticks rather than stepping; turns amber, then red,
            as time runs out. */}
        <motion.div
          className={`h-full ${
            secondsRemaining <= 5 ? 'bg-critical' : secondsRemaining <= 10 ? 'bg-warning' : 'bg-primary'
          }`}
          initial={false}
          animate={{ width: `${progress}%` }}
          transition={{ duration: 0.9, ease: 'linear' }}
        />
      </div>

      <div className={quickChoice ? 'p-3' : 'p-5 sm:p-7'}>
        <h2 className={quickChoice ? 'break-words text-base font-semibold leading-snug' : 'text-xl font-semibold leading-snug'}>
          {question.prompt}
        </h2>

        {question.interaction ? (
          <InteractiveCheckpointAnswer interaction={question.interaction}
            draft={checkpoint.freeText} disabled={!editable} onChange={onSetFreeText} />
        ) : quickChoice && question.options?.length ? (
          <fieldset className="mt-2 grid gap-1" disabled={!editable}>
            <legend className="sr-only">Answer choices</legend>
            <p className="text-xs text-muted-foreground">Choose an answer to submit it.</p>
            {question.options.map((option, index) => (
              <button
                key={index}
                type="button"
                onClick={() => { if (editable) onSubmit(index) }}
                className="min-h-9 break-words rounded-lg border border-border px-2.5 py-1 text-left text-sm leading-tight hover:border-primary hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-65"
              >
                {option}
              </button>
            ))}
          </fieldset>
        ) : hasOptions ? (
          <fieldset
            className="mt-6 grid gap-3"
            disabled={!editable}
          >
            <legend className="sr-only">
              Choose one answer
            </legend>

            {question.options!.map((option, index) => {
              const selected =
                checkpoint.selectedOption === index

              return (
                <label
                  key={`${question.question_id}-${index}`}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
                    selected
                      ? 'border-info bg-info/5'
                      : 'border-border hover:bg-muted/60'
                  } ${
                    !editable
                      ? 'cursor-default opacity-70'
                      : ''
                  }`}
                >
                  <input
                    type="radio"
                    name={`answer-${question.question_id}`}
                    value={index}
                    checked={selected}
                    onChange={() => onSelectOption(index)}
                    className="mt-1 h-4 w-4 accent-[var(--info)]"
                  />

                  <span className="text-sm leading-6">
                    {option}
                  </span>
                </label>
              )
            })}
          </fieldset>
        ) : (
          <div className="mt-6">
            <label
              htmlFor={`answer-${question.question_id}`}
              className="text-sm font-medium"
            >
              Your answer
            </label>

            <textarea
              id={`answer-${question.question_id}`}
              rows={5}
              maxLength={4000}
              value={checkpoint.freeText}
              disabled={!editable}
              onChange={(event) => {
                onSetFreeText(event.target.value)
                // Typing an answer is a good moment for the camera to learn
                // this student's normal (#166); it stays on this device.
                markLookingAtScreen()
              }}
              className="mt-2 w-full resize-y rounded-xl border border-border bg-input-background p-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-70"
            />
          </div>
        )}

        <CheckpointOutcome checkpoint={checkpoint} />

        {!quickChoice && (
          checkpoint.phase === 'answering' ||
          checkpoint.phase === 'rejected'
        ) && (
          <button
            type="button"
            onClick={() => onSubmit()}
            disabled={!editable || !answerPresent}
            className="mt-6 w-full rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
          >
            Submit answer
          </button>
        )}

        {checkpoint.phase === 'submitting' && (
          <p
            role="status"
            className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-info"
          >
            <RefreshCw
              aria-hidden="true"
              size={17}
              className="animate-spin"
            />
            Saving your answer…
          </p>
        )}
      </div>
    </article>
  )
}

function CheckpointOutcome({
  checkpoint,
  onDismissMissed,
  finished = false,
  reviewAvailable = false,
}: {
  checkpoint: CheckpointState
  onDismissMissed?: () => void
  finished?: boolean
  reviewAvailable?: boolean
}) {
  if (checkpoint.phase === 'unconfirmed') {
    return (
      <div role="status" className="mt-6 rounded-xl border border-warning/30 bg-warning/5 p-4">
        <p className="font-semibold text-warning">Answer confirmation unavailable</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Your answer was sent, but we could not confirm whether it was saved.{' '}
          {finished
            ? reviewAvailable
              ? 'The session is over. Check the session review for your saved answers.'
              : 'The session was cancelled. Ask your lecturer to confirm the answer status.'
            : 'Please stay on this page while your connection recovers.'}
        </p>
      </div>
    )
  }

  if (checkpoint.phase === 'missed') {
    return (
      <div
        className="relative mt-6 rounded-xl border border-warning/30 bg-warning/5 p-4"
      >
        {onDismissMissed && (
          <button type="button" aria-label="Dismiss response window closed notice"
            onClick={onDismissMissed}
            className="absolute right-2 top-2 grid size-8 place-items-center rounded-md hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <X aria-hidden="true" size={16} />
          </button>
        )}
        <p role="status" className="flex items-center gap-2 pr-8 font-semibold text-warning">
          <Clock3 aria-hidden="true" size={18} />
          Response window closed
        </p>

        <p className="mt-1 text-sm text-muted-foreground">
          No answer was recorded for this checkpoint.
          {!finished && ' You can continue participating in the session.'}
        </p>
      </div>
    )
  }

  if (checkpoint.phase === 'rejected') {
    return (
      <div
        role="alert"
        className="mt-5 rounded-xl border border-critical/30 bg-critical/5 p-4 text-sm"
      >
        <p className="font-semibold text-critical">
          Answer not accepted
        </p>

        <p className="mt-1 text-muted-foreground">
          {checkpoint.receipt?.reason ??
            (finished ? 'This answer was not accepted before the session ended.' : 'Please check your answer and try again.')}
        </p>
      </div>
    )
  }

  if (checkpoint.phase !== 'submitted') {
    return null
  }

  const feedback = checkpoint.feedback

  const resultLabel =
    feedback?.correct === true
      ? 'Correct answer'
      : feedback?.correct === false
        ? 'Not quite'
        : 'Answer received'

  const ResultIcon =
    feedback?.correct === false
      ? XCircle
      : CheckCircle2

  const resultColour =
    feedback?.correct === false
      ? 'text-warning'
      : 'text-success'

  return (
    <div
      role="status"
      className="mt-6 rounded-xl border border-border bg-muted/50 p-4"
    >
      <p
        className={`flex items-center gap-2 font-semibold ${resultColour}`}
      >
        <ResultIcon aria-hidden="true" size={19} />
        {resultLabel}
      </p>

      {feedback?.explanation && (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
          {feedback.explanation}
        </p>
      )}

      {feedback?.source_slide !== null &&
        feedback?.source_slide !== undefined && (
          <p className="mt-2 text-xs font-medium text-info">
            Review {sourcePlace(feedback.source_label, feedback.source_slide).toLowerCase()}
          </p>
        )}
    </div>
  )
}

function sessionStateLabel(
  status: StudentSession['status'],
  paused: boolean,
): string {
  if (status === 'active') return paused ? 'Paused' : 'Live'
  const labels: Record<string, string> = {
    prepared: 'Not started',
    ended: 'Ended',
    cancelled: 'Cancelled',
  }
  return labels[status] ?? status
}

function WaitingCard({
  sessionId,
  sessionStatus,
  paused,
}: {
  sessionId: string
  sessionStatus: StudentSession['status']
  paused: boolean
}) {
  const ended =
    sessionStatus === 'ended' ||
    sessionStatus === 'cancelled'

  return (
    <div className="rounded-xl border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-secondary">
        {ended ? (
          <CheckCircle2
            aria-hidden="true"
            className="text-muted-foreground"
          />
        ) : (
          <Clock3
            aria-hidden="true"
            className="text-info"
          />
        )}
      </div>

      <h2 className="mt-4 text-xl font-semibold">
        {ended
          ? sessionStatus === 'cancelled' ? 'This session was cancelled' : 'This session has ended'
          : paused
            ? 'Session paused'
            : 'Waiting for the next checkpoint'}
      </h2>

      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-muted-foreground">
        {ended
          ? sessionStatus === 'cancelled' ? 'There is no post-session review for a cancelled session.' : 'Review your saved answers, see how you did, and what to revisit before the next class.'
          : paused
            ? 'The lecturer has paused the session. Checkpoints will resume automatically when the session continues.'
            : 'Stay on this page. The lecturer’s next question will appear automatically.'}
      </p>

      {sessionStatus === 'ended' && (
        <Link
          to={`/student/session/${sessionId}/summary`}
          className={`${buttonStyles()} mt-5`}
        >
          See how you did
        </Link>
      )}
    </div>
  )
}

function ConnectionNotice({
  status,
}: {
  status: LiveConnectionStatus
}) {
  if (
    status === 'connected' ||
    status === 'ended'
  ) {
    return null
  }

  const copy: Record<
    Exclude<LiveConnectionStatus, 'connected' | 'ended'>,
    string
  > = {
    connecting: 'Connecting to the live session…',
    recovering: 'Connected again. Restoring the latest session state…',
    reconnecting: 'Connection interrupted. Your page will reconnect automatically.',
    offline: 'You appear to be offline. Reconnection will start when your network returns.',
    forbidden: 'You are not permitted to join this session. Return to your assigned sessions.',
    disconnected: 'The live connection is unavailable.',
  }

  return (
    <div
      role="status"
      className="mt-4 rounded-xl border border-warning/30 bg-card p-4 text-sm"
    >
      <p className="flex items-center gap-2 font-medium text-warning">
        <RefreshCw
          aria-hidden="true"
          size={17}
          className={
            status === 'connecting' ||
            status === 'reconnecting'
              ? 'animate-spin'
              : ''
          }
        />

        {copy[status]}
      </p>

      {(
        status === 'reconnecting' ||
        status === 'offline' ||
        status === 'recovering'
      ) && (
        <p className="mt-1 text-muted-foreground">
          Answer controls remain locked until recovery is complete.
        </p>
      )}
    </div>
  )
}

function useCurrentTime(enabled: boolean): number {
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    if (!enabled) return

    const timer = window.setInterval(
      () => setNow(Date.now()),
      250,
    )

    return () => window.clearInterval(timer)
  }, [enabled])

  return now
}
