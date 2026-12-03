import { apiAuthenticatedGet, apiAuthenticatedRequest, type Page } from '../../api'
import type { CameraSummary } from './camera'

export type SessionStatus = 'prepared' | 'active' | 'ending' | 'ended' | 'cancelled'

export interface SessionSummary {
  id: string
  course_code: string
  title: string
  status: SessionStatus
  starts_at: string | null
  ended_at: string | null
  lecturer_id: string
  participant_count: number
  questions_delivered: number
  paused: boolean
  teams_meeting_id: string | null
  teams_join_url?: string | null
  end_when_lecturer_leaves?: boolean
  started_at?: string | null
}

export interface SessionResponse {
  id: string
  question_id: string
  student_id: string
  selected_option: number | null
  free_text: string | null
  is_correct: boolean | null
  elapsed_ms: number | null
  submitted_at: string
}

const session = (id: string) => `/sessions/${encodeURIComponent(id)}`

export interface QuestionBreakdown {
  number: number
  question_id: string
  prompt: string
  type: string
  options: string[] | null
  correct_option: number | null
  topic: string | null
  eligible: number
  answers: number
  correct: number
  marked: number
  option_counts: number[] | null
  median_seconds: number | null
}

export interface StudentBreakdown {
  student_id: string
  name: string
  answered: number
  correct: number
  marked: number
  missed: number
}

export interface SessionBreakdown {
  session_id: string
  questions: QuestionBreakdown[]
  students: StudentBreakdown[]
}

/** Each question and each student in a session, for its lecturer. */
export function getBreakdown(id: string): Promise<SessionBreakdown> {
  return apiAuthenticatedGet<SessionBreakdown>(`${session(id)}/breakdown`)
}

/** Whether the camera worked in a session, as class totals. */
export function getCameraSummary(id: string): Promise<CameraSummary> {
  return apiAuthenticatedGet<CameraSummary>(`${session(id)}/camera`)
}

export function listSessions(limit = 100): Promise<Page<SessionSummary>> {
  return apiAuthenticatedGet<Page<SessionSummary>>(`/sessions?limit=${limit}`)
}

export function getSession(id: string): Promise<SessionSummary> {
  return apiAuthenticatedGet<SessionSummary>(session(id))
}

/** Every response a session holds, read a page at a time. A student is
 * given only their own. */
export async function listAllResponses(id: string, signal?: AbortSignal): Promise<SessionResponse[]> {
  const all: SessionResponse[] = []
  for (let offset = 0; ; offset += 200) {
    const page = await apiAuthenticatedRequest<Page<SessionResponse>>(
      `${session(id)}/responses?limit=200&offset=${offset}`, { signal },
    )
    all.push(...page.items)
    if (all.length >= page.total || page.items.length === 0) return all
  }
}

export interface StudentSummary {
  session_id: string
  student_id: string
  questions_attempted: number
  questions_missed: number
  comprehension_by_topic: Record<string, string>
  /** Next steps, from comprehension and missed questions only, never engagement. */
  action_items?: { kind: 'revisit_topic' | 'review_missed'; text: string; topic: string | null }[]
}

/** A student's own summary of one session. */
export function getStudentSummary(sessionId: string, studentId: string): Promise<StudentSummary> {
  return apiAuthenticatedGet<StudentSummary>(
    `${session(sessionId)}/summary/${encodeURIComponent(studentId)}`,
  )
}

export interface SessionChanges {
  title?: string
  starts_at?: string | null
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
})

/** Rename a session, or move one that has not started. */
export function updateSession(id: string, changes: SessionChanges): Promise<SessionSummary> {
  return apiAuthenticatedRequest(session(id), send('PATCH', changes))
}

/** Prepare the same class again, for the same course. */
export function copySession(id: string, changes: SessionChanges = {}): Promise<SessionSummary> {
  return apiAuthenticatedRequest(`${session(id)}/copy`, send('POST', changes))
}

/** Remove a cancelled session. */
export function deleteSession(id: string): Promise<void> {
  return apiAuthenticatedRequest(session(id), send('DELETE'))
}
