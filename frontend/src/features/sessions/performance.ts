import type { StudentBreakdown } from './sessionsApi.ts'

/** A student needs at least this many marked answers before they are placed in
 * either group: one lucky or unlucky answer says little about a student. */
export const MIN_MARKED = 2
/** Right on at least this share of marked answers: high performing. */
export const HIGH_FROM = 0.8
/** Right on less than this share: among those who need support. */
export const LOW_BELOW = 0.5
/** Each group lists at most this many students, so the panel stays short. */
export const MAX_PER_GROUP = 5

export interface PerformanceEntry {
  student: StudentBreakdown
  /** Share of marked answers that were right, 0 to 1. */
  score: number
}

export interface PerformanceGroups {
  high: PerformanceEntry[]
  low: PerformanceEntry[]
  /** Students with too few marked answers to place in either group. */
  tooFew: number
}

/**
 * Splits a session's students into the highest and lowest performers.
 *
 * Fixed thresholds, not "top 3 and bottom 3": when the whole class did well,
 * nobody is listed as struggling just for being last, and the other way round.
 * High performers are listed best first; those who need support worst first,
 * with more missed questions ranking them lower on a tie.
 */
export function performanceGroups(students: StudentBreakdown[]): PerformanceGroups {
  const placed: PerformanceEntry[] = []
  let tooFew = 0
  for (const student of students) {
    if (student.marked < MIN_MARKED) {
      tooFew += 1
      continue
    }
    placed.push({ student, score: student.correct / student.marked })
  }
  const byName = (a: PerformanceEntry, b: PerformanceEntry) => a.student.name.localeCompare(b.student.name)
  const high = placed
    .filter((entry) => entry.score >= HIGH_FROM)
    .sort((a, b) => b.score - a.score || a.student.missed - b.student.missed || byName(a, b))
    .slice(0, MAX_PER_GROUP)
  const low = placed
    .filter((entry) => entry.score < LOW_BELOW)
    .sort((a, b) => a.score - b.score || b.student.missed - a.student.missed || byName(a, b))
    .slice(0, MAX_PER_GROUP)
  return { high, low, tooFew }
}
