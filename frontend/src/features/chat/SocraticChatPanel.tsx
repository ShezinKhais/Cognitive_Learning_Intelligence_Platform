import {
  BookOpen,
  CircleStop,
  MessageCircleQuestion,
  Send,
  Sparkles,
} from 'lucide-react'
import {
  type FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { Link } from 'react-router'

import { MAX_CHAT_QUESTION_LENGTH } from './chatApi'
import { StudentChatHistoryManager } from './StudentChatHistoryManager'
import { splitCitations } from './chatState'
import type { ChatExchange } from './chatTypes'
import { useSocraticChat } from './useSocraticChat'

const STARTERS = [
  'Can you help me understand the main idea from this session?',
  'Ask me a question that checks my understanding.',
  'Can you give me a hint about the topic we just covered?',
]

export function SocraticChatPanel({
  sessionId,
  compact = false,
  discussion = false,
  sessionReview = false,
  liveCheckpointReview = false,
  checkpointQuestionId,
  discussionSince,
  discussionUntil,
  discussionRollingMinutes,
}: {
  sessionId: string
  compact?: boolean
  discussion?: boolean
  sessionReview?: boolean
  liveCheckpointReview?: boolean
  checkpointQuestionId?: string
  discussionSince?: string
  discussionUntil?: string
  discussionRollingMinutes?: number
}) {
  const {
    state,
    historyLoading,
    historyError,
    saveWarning,
    retryHistory,
    setDraft,
    submit,
    cancel,
    askFollowUp,
    clearError,
  } = useSocraticChat(sessionId, discussionSince, discussionUntil, discussion, discussionRollingMinutes)
  const headingId = useId()
  const end = useRef<HTMLDivElement>(null)
  const active = Boolean(state.activeId)
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    end.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'nearest' })
  }, [state.exchanges])

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void submit()
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`mx-auto flex w-full flex-col ${compact ? 'min-h-[20rem] sm:min-h-[30rem]' : 'min-h-[42rem]'} rounded-xl border border-border bg-card shadow-[var(--shadow-card)]`}
    >
      <header className="border-b border-border p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-secondary text-info">
            <Sparkles aria-hidden="true" size={20} />
          </span>
          <div>
            <h2 id={headingId} className="font-semibold">
              {discussion ? 'Ask about the discussion' : 'Socratic learning assistant'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {discussion ? 'Catch up from published, timestamped meeting notes' : 'Lecture material, live catch-up and guided study'}
            </p>
          </div>
        </div>
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-foreground">
          Ask about the material, or ask what you missed for a transcript-based recap. General study guidance is labelled. Checkpoint explanations become available after the response window closes.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setHistoryOpen((value) => !value)}
            aria-expanded={historyOpen}
            className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            {historyOpen ? 'Hide chat history' : 'My chat history'}
          </button>
          {historyLoading && (
            <span role="status" className="text-xs text-muted-foreground">
              Loading previous conversations…
            </span>
          )}
          {historyError && (
            <>
              <span role="alert" className="text-xs text-critical">{historyError}</span>
              <button type="button" onClick={retryHistory} className="text-xs font-semibold underline">
                Retry loading previous conversations
              </button>
            </>
          )}
        </div>
        {saveWarning && (
          <p role="status" className="mt-2 text-xs text-muted-foreground">
            You can read this reply here. C.L.I.P. could not save it to your chat history.
          </p>
        )}
        {historyOpen && <StudentChatHistoryManager />}
        {liveCheckpointReview && <button type="button"
          className="mt-3 mr-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          disabled={active} onClick={() => void submit('What did I miss in the lecture?')}>
          Catch me up on the lecture
        </button>}
        {liveCheckpointReview && (
          <button
            type="button"
            disabled={active}
            onClick={() => void submit(checkpointQuestionId ? 'Explain my selected checkpoint answer' : 'Explain my last incorrect checkpoint answer', checkpointQuestionId)}
            className="mt-3 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            {checkpointQuestionId
              ? 'Explain my selected checkpoint answer'
              : 'Explain my last incorrect checkpoint answer'}
          </button>
        )}
        {sessionReview && !discussion && (
          <button
            type="button"
            disabled={active}
            onClick={() => void submit('What should I revise?')}
            className="mt-3 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
          >
            What should I revise?
          </button>
        )}
      </header>

      <div
        className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5"
        aria-live="polite"
        aria-busy={active}
      >
        {state.exchanges.length === 0 ? (
          <ChatWelcome discussion={discussion} onSelect={(prompt) => void submit(prompt)} />
        ) : (
          state.exchanges.map((exchange) => (
            <Exchange
              key={exchange.id}
              exchange={exchange}
              discussion={discussion}
              onFollowUp={askFollowUp}
              disabled={active}
            />
          ))
        )}

        {state.error && (
          <div role="alert" className="rounded-lg border border-critical/30 p-4 text-sm">
            <p className="font-semibold text-critical">The assistant is unavailable</p>
            <p className="mt-1 text-muted-foreground">{state.error}</p>
            <button
              type="button"
              onClick={clearError}
              className="mt-2 font-medium text-info link-sweep"
            >
              Dismiss
            </button>
          </div>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={onSubmit} className="border-t border-border p-4">
        <label htmlFor={`${headingId}-question`} className="sr-only">
          Ask about this session
        </label>
        <textarea
          id={`${headingId}-question`}
          value={state.draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          maxLength={MAX_CHAT_QUESTION_LENGTH}
          rows={compact ? 2 : 3}
          disabled={active}
          placeholder="Ask for a hint or help understanding a concept…"
          className="w-full resize-none rounded-lg border border-border bg-input-background px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {state.draft.length}/{MAX_CHAT_QUESTION_LENGTH}
          </span>
          {active ? (
            <button
              type="button"
              onClick={cancel}
              disabled={state.phase === 'cancelling'}
              className="inline-flex items-center gap-2 rounded-lg border border-critical px-4 py-2 text-sm font-semibold text-critical disabled:opacity-60"
            >
              <CircleStop aria-hidden="true" size={17} />
              {state.phase === 'cancelling' ? 'Stopping…' : 'Stop response'}
            </button>
          ) : (
            <button
              type="submit"
              disabled={!state.draft.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send aria-hidden="true" size={17} />
              Ask
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

function ChatWelcome({ onSelect, discussion }: { onSelect: (prompt: string) => void; discussion: boolean }) {
  return (
    <div className="py-6 text-center">
      <MessageCircleQuestion aria-hidden="true" className="mx-auto text-info" size={34} />
      <h3 className="mt-3 font-semibold">What would you like to explore?</h3>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        {discussion ? 'Ask what you missed. Answers use the published minutes and link back to their sources.' : 'Ask about this class and the assistant will use the linked lecture material to guide you.'}
      </p>
      <div className="mx-auto mt-5 grid max-w-lg gap-2 text-left">
        {(discussion ? ['Summarize what was discussed in this time range.', 'What main ideas did I miss?'] : STARTERS).map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => onSelect(prompt)}
            className="rounded-lg border border-border p-3 text-sm hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  )
}

function Exchange({
  exchange,
  discussion,
  onFollowUp,
  disabled,
}: {
  exchange: ChatExchange
  discussion: boolean
  onFollowUp: (prompt: string) => void
  disabled: boolean
}) {
  return (
    <article className="space-y-3">
      <div className="ml-auto max-w-[88%] rounded-2xl rounded-br-sm bg-primary px-4 py-3 text-sm text-primary-foreground">
        {exchange.question}
      </div>
      <div className="max-w-[94%] rounded-2xl rounded-bl-sm bg-muted px-4 py-3 text-sm">
        {exchange.answer ? (
          <AnswerText exchange={exchange} />
        ) : exchange.phase === 'streaming' ? (
          <p className="text-muted-foreground">Finding the best source…</p>
        ) : null}

        {exchange.phase === 'cancelled' && (
          <StateNote title="Response stopped" detail={exchange.explanation} />
        )}
        {exchange.phase === 'unsupported' && (
          <StateNote title="I can’t help with that request" detail={exchange.explanation} />
        )}
        {exchange.phase === 'empty-retrieval' && (
          <StateNote title="No matching lecture material" detail={exchange.explanation} />
        )}
        {exchange.phase === 'failed' && (
          <StateNote title="Response interrupted" detail="Please try asking again." />
        )}

        {exchange.phase === 'completed' && exchange.general && (
          <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
            General answer, not from your lecturer’s material. Check it against the lecture.
          </p>
        )}

        {exchange.citations.length > 0 && (
          <div className="mt-4 border-t border-border pt-3">
            <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <BookOpen aria-hidden="true" size={15} /> Sources
            </p>
            <ul className="mt-2 space-y-2">
              {exchange.citations.map((citation) => {
                const location = citation.source_slide !== null
                  ? `Slide ${citation.source_slide}`
                  : citation.source_section != null
                    ? `Section ${citation.source_section}`
                  : citation.source_page !== null
                    ? `Page ${citation.source_page}`
                    : citation.source_note_id ? 'Session record' : 'Lecture material'
                return (
                  <li
                    key={citation.id}
                    id={citation.number ? sourceId(exchange.id, citation.number) : undefined}
                    className="scroll-mt-4 rounded-lg border border-border bg-card p-3 target:ring-2 target:ring-ring"
                  >
                    <p className="text-xs font-semibold">
                      {citation.number && <span className="mr-1.5 text-muted-foreground">[{citation.number}]</span>}
                      {citation.material_title} · {location}
                    </p>
                    {discussion && citation.source_note_id && <a className="text-xs underline" href={`#discussion-${citation.source_note_id}`}>Read full discussion note</a>}
                    {citation.source_session_id && (
                      <Link className="text-xs underline" to={`/student/reviews/${citation.source_session_id}`}>
                        Open lesson review
                      </Link>
                    )}
                    {citation.excerpt && (
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{citation.excerpt}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>

      {exchange.followUps.length > 0 && exchange.phase === 'completed' && (
        <div className="flex flex-wrap gap-2 pl-2">
          {exchange.followUps.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={disabled}
              onClick={() => onFollowUp(prompt)}
              className="rounded-full border border-info/30 px-3 py-1.5 text-xs font-medium text-info hover:bg-muted disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </article>
  )
}

function StateNote({ title, detail }: { title: string; detail: string | null }) {
  return (
    <div className="mt-2">
      <p className="font-semibold">{title}</p>
      {detail && <p className="mt-1 text-muted-foreground">{detail}</p>}
    </div>
  )
}

function sourceId(exchangeId: string, number: number): string {
  return `source-${exchangeId}-${number}`
}

/** The answer, with each [n] it cites as a small link to that source below
 * it. A number with no source to point at stays as written. */
function AnswerText({ exchange }: { exchange: ChatExchange }) {
  const numbered = new Map(
    exchange.citations.flatMap((citation) => (citation.number ? [[citation.number, citation] as const] : [])),
  )
  return (
    <p className="whitespace-pre-wrap leading-6">
      {splitCitations(exchange.answer).map((part, index) => {
        if (typeof part === 'string') return part
        const source = numbered.get(part)
        if (!source) return `[${part}]`
        return (
          <a
            key={index}
            href={`#${sourceId(exchange.id, part)}`}
            className="mx-0.5 inline-flex h-4 min-w-4 -translate-y-1 items-center justify-center rounded bg-card px-1 align-baseline text-[0.68rem] font-semibold text-primary ring-1 ring-border hover:bg-primary hover:text-primary-foreground"
            aria-label={`Source ${part}: ${source.material_title}`}
          >
            {part}
          </a>
        )
      })}
    </p>
  )
}
