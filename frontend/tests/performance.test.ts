import assert from 'node:assert/strict'
import test from 'node:test'

import { MAX_PER_GROUP, performanceGroups } from '../src/features/sessions/performance.ts'
import type { StudentBreakdown } from '../src/features/sessions/sessionsApi.ts'

let next = 0
const student = (name: string, correct: number, marked: number, missed = 0): StudentBreakdown => ({
  student_id: `s${next++}`,
  name,
  answered: marked,
  correct,
  marked,
  missed,
})

test('splits students into high performing and needing support', () => {
  const groups = performanceGroups([
    student('Ana', 5, 5),
    student('Ben', 4, 5),
    student('Cal', 3, 5), // 60%: in neither group
    student('Dee', 1, 5),
    student('Eli', 0, 4),
  ])
  assert.deepEqual(groups.high.map((e) => e.student.name), ['Ana', 'Ben'])
  assert.deepEqual(groups.low.map((e) => e.student.name), ['Eli', 'Dee'])
  assert.equal(groups.tooFew, 0)
})

test('a student with too few marked answers is in neither group', () => {
  const groups = performanceGroups([student('Ana', 1, 1), student('Ben', 0, 0, 3)])
  assert.equal(groups.high.length, 0)
  assert.equal(groups.low.length, 0)
  assert.equal(groups.tooFew, 2)
})

test('a class that all did well has nobody listed as needing support', () => {
  const groups = performanceGroups([student('Ana', 5, 5), student('Ben', 4, 5)])
  assert.equal(groups.low.length, 0)
})

test('more missed questions ranks lower on a tie', () => {
  const groups = performanceGroups([student('Ana', 1, 4, 0), student('Ben', 1, 4, 2)])
  assert.deepEqual(groups.low.map((e) => e.student.name), ['Ben', 'Ana'])
})

test('each group is capped', () => {
  const many = Array.from({ length: 9 }, (_, i) => student(`S${i}`, 0, 3))
  assert.equal(performanceGroups(many).low.length, MAX_PER_GROUP)
})
