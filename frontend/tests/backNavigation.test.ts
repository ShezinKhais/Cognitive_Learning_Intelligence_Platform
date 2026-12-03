import assert from 'node:assert/strict'
import test from 'node:test'

import { backAction, historyIndex } from '../src/components/shell/back.ts'

// Each role's home page.
const HOMES = ['/lecturer/sessions', '/student', '/admin']

test('a page reached from another goes back to it', () => {
  assert.equal(backAction('/lecturer/materials', 3, HOMES), 'history')
  assert.equal(backAction('/lecturer/sessions/abc/results', 1, HOMES), 'history')
})

test('a home page opened directly has no back arrow', () => {
  assert.equal(backAction('/lecturer/sessions', 0, HOMES), null)
  assert.equal(backAction('/lecturer/sessions/', 0, HOMES), null)
  assert.equal(backAction('/', 0, HOMES), null)
})

test('any other page opened directly goes home', () => {
  // Menu pages too: the meeting panel's class tools open them directly.
  assert.equal(backAction('/lecturer/materials', 0, HOMES), 'home')
  assert.equal(backAction('/lecturer/sessions/abc/results', 0, HOMES), 'home')
  assert.equal(backAction('/materials/xyz/review', 0, HOMES), 'home')
})

test('the history index is read safely', () => {
  assert.equal(historyIndex({ idx: 2, key: 'k' }), 2)
  assert.equal(historyIndex(null), 0)
  assert.equal(historyIndex({ idx: 'x' }), 0)
  assert.equal(historyIndex(undefined), 0)
})
