import assert from 'node:assert/strict'
import test from 'node:test'

import { panelLinks } from '../src/teams/lecturerMeeting.ts'

const labels = (status: string | undefined) => panelLinks('s 1', status).map((link) => link.label)

test('a running class links to the dashboard, minutes and the workspace', () => {
  assert.deepEqual(labels('active'), [
    'Full class dashboard',
    'Discussion minutes',
    'Materials and questions',
    'Breakout rooms',
    'All sessions',
  ])
})

test('an ended class adds its results', () => {
  assert.ok(labels('ended').includes('Results'))
  assert.ok(!labels('active').includes('Results'))
})

test('a cancelled class has no minutes', () => {
  assert.ok(!labels('cancelled').includes('Discussion minutes'))
})

test('the session id is encoded in its paths', () => {
  const paths = panelLinks('s 1', 'ended').map((link) => link.path)
  assert.ok(paths.includes('/lecturer/sessions/s%201/results'))
  assert.ok(paths.includes('/lecturer/sessions/s%201/live'))
})
