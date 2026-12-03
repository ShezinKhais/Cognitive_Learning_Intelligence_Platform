import {
  useEffect,
  useState,
} from 'react'

import {
  getAccessToken,
} from '../../api'
import { actionForClose } from '../materials/closeCodes'
import { isRoomStatus, updateRooms, type RoomStatus } from './rooms'
import {
  acknowledgeSessionAlert,
  getOpenSessionAlerts,
} from './alertApi'
import { renewAfterRefusal, signOutToLogin } from '../realtime/tokenRefusal'

export type LiveConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'unavailable'

export type LiveSessionStatus =
  | 'prepared'
  | 'active'
  | 'ending'
  | 'ended'
  | 'cancelled'

export interface LiveSessionState {
  session_id: string
  status: LiveSessionStatus
  participant_count: number
  active_question_id: string | null
  questions_delivered: number
  paused: boolean
}

export interface LiveQuestion {
  question_id: string
  prompt: string
  options: string[] | null
  closes_at: string
  window_seconds: number
  source_slide: number | null
}

export type QuestionCloseReason =
  | 'window_elapsed'
  | 'lecturer_closed'
  | 'session_ended'

export interface ClosedQuestion {
  question_id: string
  reason: QuestionCloseReason
  respondents: number
  eligible: number
}

export type LiveAlertKind =
  | 'topic_difficulty'
  | 'student_disengagement'
  | 'breakout_inactive'

export interface LiveAlert {
  alert_id: string
  kind: LiveAlertKind
  message: string
  reason: string
  confidence: number

  explanation?: string

  explanation_source?:
    | 'ai'
    | 'fallback'

  confidence_reasons?: string[]

  recommendation?: string
}

export interface LiveSessionNotice {
  code: string
  detail: string | null
}

interface ServerEvent {
  type: string
  seq?: number
  data?: unknown
}

interface ReadyPayload {
  resumed_from_seq: number | null
  stream_id: string | null
}

interface UseLiveSessionResult {
  connectionStatus: LiveConnectionStatus
  sessionState: LiveSessionState | null
  activeQuestion: LiveQuestion | null
  closedQuestion: ClosedQuestion | null
  alerts: LiveAlert[]
  sessionNotice: LiveSessionNotice | null
  acknowledgeAlert: (
    alertId: string,
  ) => Promise<void>
  rooms: RoomStatus[]
  ending: SessionEnding | null
  clearEnding: () => void
}

function liveSocketUrl(): string {
  const url = new URL(
    '/ws/session',
    window.location.origin,
  )

  url.protocol =
    window.location.protocol === 'https:'
      ? 'wss:'
      : 'ws:'

  return url.toString()
}

function isLiveSessionState(
  value: unknown,
): value is LiveSessionState {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false
  }

  const state =
    value as Record<string, unknown>

  return (
    typeof state.session_id === 'string' &&
    typeof state.status === 'string' &&
    typeof state.participant_count === 'number' &&
    (
      state.active_question_id === null ||
      typeof state.active_question_id === 'string'
    ) &&
    typeof state.questions_delivered === 'number' &&
    typeof state.paused === 'boolean'
  )
}

function isLiveQuestion(
  value: unknown,
): value is LiveQuestion {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false
  }

  const question =
    value as Record<string, unknown>

  const optionsValid =
    question.options === null ||
    (
      Array.isArray(question.options) &&
      question.options.every(
        (option) =>
          typeof option === 'string',
      )
    )

  return (
    typeof question.question_id === 'string' &&
    typeof question.prompt === 'string' &&
    optionsValid &&
    typeof question.closes_at === 'string' &&
    typeof question.window_seconds === 'number' &&
    (
      question.source_slide === null ||
      typeof question.source_slide === 'number'
    )
  )
}

function isClosedQuestion(
  value: unknown,
): value is ClosedQuestion {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false
  }

  const closed =
    value as Record<string, unknown>

  return (
    typeof closed.question_id === 'string' &&
    typeof closed.reason === 'string' &&
    typeof closed.respondents === 'number' &&
    typeof closed.eligible === 'number'
  )
}

function isLiveAlertKind(
  value: unknown,
): value is LiveAlertKind {
  return (
    value === 'topic_difficulty' ||
    value === 'student_disengagement' ||
    value === 'breakout_inactive'
  )
}

function isLiveAlert(
  value: unknown,
): value is LiveAlert {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false
  }

  const alert =
    value as Record<string, unknown>

  const explanationValid =
    alert.explanation === undefined ||
    typeof alert.explanation === 'string'

  const explanationSourceValid =
    alert.explanation_source === undefined ||
    alert.explanation_source === 'ai' ||
    alert.explanation_source === 'fallback'

  const confidenceReasonsValid =
    alert.confidence_reasons === undefined ||
    (
      Array.isArray(
        alert.confidence_reasons,
      ) &&
      alert.confidence_reasons.every(
        (reason) =>
          typeof reason === 'string',
      )
    )

  const recommendationValid =
    alert.recommendation === undefined ||
    typeof alert.recommendation === 'string'

  return (
    typeof alert.alert_id === 'string' &&
    isLiveAlertKind(alert.kind) &&
    typeof alert.message === 'string' &&
    typeof alert.reason === 'string' &&
    typeof alert.confidence === 'number' &&
    alert.confidence >= 0 &&
    alert.confidence <= 1 &&
    explanationValid &&
    explanationSourceValid &&
    confidenceReasonsValid &&
    recommendationValid
  )
}

function isLiveSessionNotice(
  value: unknown,
): value is LiveSessionNotice {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false
  }

  const notice =
    value as Record<string, unknown>

  return (
    typeof notice.code === 'string' &&
    (
      notice.detail === null ||
      notice.detail === undefined ||
      typeof notice.detail === 'string'
    )
  )
}

function isReadyPayload(
  value: unknown,
): value is ReadyPayload {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false
  }

  const ready =
    value as Record<string, unknown>

  return (
    (
      ready.resumed_from_seq === null ||
      typeof ready.resumed_from_seq === 'number'
    ) &&
    (
      ready.stream_id === null ||
      typeof ready.stream_id === 'string'
    )
  )
}

export interface SessionEnding {
  reason: 'everyone_left' | 'lecturer_left'
  ends_at: string
}

export function useLiveSession(
  sessionId: string | undefined,
): UseLiveSessionResult {
  const [
    connectionStatus,
    setConnectionStatus,
  ] = useState<LiveConnectionStatus>(
    'connecting',
  )

  const [
    sessionState,
    setSessionState,
  ] = useState<LiveSessionState | null>(
    null,
  )

  const [
    activeQuestion,
    setActiveQuestion,
  ] = useState<LiveQuestion | null>(
    null,
  )

  const [
    closedQuestion,
    setClosedQuestion,
  ] = useState<ClosedQuestion | null>(
    null,
  )

  const [
    alerts,
    setAlerts,
  ] = useState<LiveAlert[]>([])

  const [
    sessionNotice,
    setSessionNotice,
  ] = useState<LiveSessionNotice | null>(
    null,
  )

  const [rooms, setRooms] = useState<RoomStatus[]>([])
  // The linked Teams call emptied, or its lecturer left it: the class ends
  // at ends_at unless the lecturer keeps it running.
  const [ending, setEnding] = useState<SessionEnding | null>(null)

  useEffect(() => {
    if (!sessionId) {
      return
    }

    const currentSessionId =
      sessionId

    let active = true

    async function loadStoredAlerts() {
      try {
        const storedAlerts =
          await getOpenSessionAlerts(
            currentSessionId,
          )

        if (!active) {
          return
        }

        const supportedAlerts =
          storedAlerts
            .filter(
              (alert) =>
                isLiveAlertKind(
                  alert.kind,
                ),
            )
            .map(
              (alert): LiveAlert => ({
                alert_id:
                  alert.alert_id,
                kind:
                  alert.kind as LiveAlertKind,
                message:
                  alert.message,
                reason:
                  alert.reason,
                confidence:
                  alert.confidence,
                explanation:
                  alert.explanation,
                explanation_source:
                  alert.explanation_source,
                confidence_reasons:
                  alert.confidence_reasons,
                recommendation:
                  alert.recommendation,
              }),
            )

        const newestStoredAlerts =
  supportedAlerts.reverse()

setAlerts((current) => {
  const merged = [
    ...current,
  ]

  for (
    const alert of
      newestStoredAlerts
  ) {
    if (
      !merged.some(
        (existing) =>
          existing.alert_id ===
          alert.alert_id,
      )
    ) {
      merged.push(alert)
    }
  }

  return merged.slice(0, 20)
})
      } catch (error) {
        console.warn(
          'Stored alerts could not be loaded:',
          error,
        )
      }
    }

    void loadStoredAlerts()

    return () => {
      active = false
    }
  }, [sessionId])

  useEffect(() => {
    setSessionState(null)
    setActiveQuestion(null)
    setClosedQuestion(null)
    setAlerts([])
    setSessionNotice(null)

    if (!sessionId) {
      setConnectionStatus(
        'unavailable',
      )
      return
    }

    const activeSessionId: string =
      sessionId

    const token = getAccessToken()

    if (!token) {
      setConnectionStatus(
        'disconnected',
      )
      return
    }


    let socket: WebSocket | null = null
    let retryTimer: number | undefined
    let stopped = false
    let retryCount = 0
    let lastSeq = 0
    let streamId: string | null = null
    // One refresh per refusal; any message after it proves the new token.
    let tokenRenewed = false

    function connect() {
      retryTimer = undefined
      if (stopped) {
        return
      }

      setConnectionStatus(
        'connecting',
      )

      const currentSocket =
        new WebSocket(
          liveSocketUrl(),
        )

      socket = currentSocket

      currentSocket.addEventListener('message', () => {
        tokenRenewed = false
      })

      currentSocket.addEventListener(
        'open',
        () => {
          const currentToken = getAccessToken()
          if (stopped || !currentToken) {
            currentSocket.close()
            if (!stopped) {
              stopped = true
              void signOutToLogin()
            }
            return
          }
          const data: {
            token: string
            session_id: string
            last_seq?: number
            stream_id?: string
          } = {
            // The latest, so a reconnect after a refresh sends the new token.
            token: currentToken,
            session_id:
              activeSessionId,
          }

          if (
            lastSeq > 0 &&
            streamId
          ) {
            data.last_seq =
              lastSeq
            data.stream_id =
              streamId
          }

          currentSocket.send(
            JSON.stringify({
              type: 'auth',
              data,
            }),
          )
        },
      )

      currentSocket.addEventListener(
        'message',
        (event) => {
          let message: ServerEvent

          try {
            message =
              JSON.parse(
                String(event.data),
              ) as ServerEvent
          } catch {
            return
          }

          if (
            typeof message.seq === 'number' &&
            message.seq > lastSeq
          ) {
            lastSeq =
              message.seq
          }

          if (
            message.type === 'ready' &&
            isReadyPayload(
              message.data,
            )
          ) {
            retryCount = 0

            if (
              message.data
                .resumed_from_seq === null
            ) {
              lastSeq = 0
            }

            streamId =
              message.data.stream_id

            setConnectionStatus(
              'connected',
            )

            return
          }

          if (
            message.type === 'session.state' &&
            isLiveSessionState(
              message.data,
            )
          ) {
            setSessionState(
              message.data,
            )

            if (
              message.data.status === 'ended' ||
              message.data.status === 'cancelled'
            ) {
              setActiveQuestion(null)
            }

            return
          }

          if (
            message.type === 'question.delivered' &&
            isLiveQuestion(
              message.data,
            )
          ) {
            const delivered = message.data

            setActiveQuestion(delivered)

            setClosedQuestion(null)

            // The server sends no fresh session.state on a delivery, so the
            // count is kept here until the next one arrives.
            setSessionState((current) =>
              current && current.active_question_id !== delivered.question_id
                ? {
                    ...current,
                    active_question_id: delivered.question_id,
                    questions_delivered: current.questions_delivered + 1,
                  }
                : current,
            )

            return
          }

          if (
            message.type === 'question.closed' &&
            isClosedQuestion(
              message.data,
            )
          ) {
            const closed =
              message.data

            setClosedQuestion(
              closed,
            )

            setActiveQuestion(
              (current) =>
                current?.question_id ===
                closed.question_id
                  ? null
                  : current,
            )

            return
          }

          if (
            message.type === 'alert.raised' &&
            isLiveAlert(
              message.data,
            )
          ) {
            const alert =
              message.data

            setAlerts(
              (current) => {
                if (
                  current.some(
                    (existing) =>
                      existing.alert_id ===
                      alert.alert_id,
                  )
                ) {
                  return current
                }

                return [
                  alert,
                  ...current,
                ].slice(0, 20)
              },
            )

            return
          }

          if (message.type === 'session.ending') {
            const data = message.data as Partial<SessionEnding> | undefined
            setEnding(
              data && typeof data.ends_at === 'string' && (data.reason === 'everyone_left' || data.reason === 'lecturer_left')
                ? { reason: data.reason, ends_at: data.ends_at }
                : null,
            )
            return
          }

          if (message.type === 'room.status' && isRoomStatus(message.data)) {
            const update = message.data
            setRooms((current) => updateRooms(current, update))
            return
          }

          if (
            message.type === 'error' &&
            isLiveSessionNotice(
              message.data,
            )
          ) {
            const notice =
              message.data

            console.warn(
              'Live session WebSocket error:',
              notice.code,
              notice.detail ?? '',
            )

            return
          }
        },
      )

      currentSocket.addEventListener(
        'close',
        (event) => {
          if (stopped) {
            return
          }

          const action =
            actionForClose(
              event.code,
            )

          if (
            action === 'sign-in' &&
            !tokenRenewed
          ) {
            // The token may have run out while the tab slept: refresh it once
            // and reconnect before sending the lecturer to sign in.
            tokenRenewed = true
            renewAfterRefusal({
              stopped: () => stopped,
              reconnect: connect,
              retryLater: () => {
                tokenRenewed = false
                setConnectionStatus('disconnected')
                retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** retryCount++, 10_000))
              },
            })
            return
          }

          if (
            action === 'sign-in'
          ) {
            stopped = true

            signOutToLogin()

            return
          }

          if (
            action === 'stop'
          ) {
            stopped = true

            setConnectionStatus(
              'unavailable',
            )

            return
          }

          setConnectionStatus(
            'disconnected',
          )

          const delay =
            Math.min(
              1000 *
                2 ** retryCount,
              10_000,
            )

          retryCount += 1

          retryTimer =
            window.setTimeout(
              connect,
              delay,
            )
        },
      )

      currentSocket.addEventListener(
        'error',
        () => {
          currentSocket.close()
        },
      )
    }

    function resumeConnection() {
      if (stopped || document.hidden || retryTimer === undefined) return
      window.clearTimeout(retryTimer)
      retryTimer = undefined
      connect()
    }

    document.addEventListener('visibilitychange', resumeConnection)
    window.addEventListener('online', resumeConnection)
    connect()

    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', resumeConnection)
      window.removeEventListener('online', resumeConnection)

      if (
        retryTimer !== undefined
      ) {
        window.clearTimeout(
          retryTimer,
        )
      }

      socket?.close()
    }
  }, [sessionId])

  async function acknowledgeAlert(
    alertId: string,
  ): Promise<void> {
    if (!sessionId) {
      return
    }

    await acknowledgeSessionAlert(
      sessionId,
      alertId,
    )

    setAlerts(
      (current) =>
        current.filter(
          (alert) =>
            alert.alert_id !==
            alertId,
        ),
    )
  }

  return {
    connectionStatus,
    sessionState,
    activeQuestion,
    closedQuestion,
    alerts,
    sessionNotice,
    rooms,
    acknowledgeAlert,
    ending,
    clearEnding: () => setEnding(null),
  }
}
