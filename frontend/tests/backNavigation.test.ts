import assert from 'node:assert/strict'
import test from 'node:test'

import { backAction, historyIndex } from '../src/components/shell/back.ts'

const TOP = ['/lecturer/sessions', '/lecturer/materials', '/student']

test('a page reached from another goes back to it', () => {
  assert.equal(backAction('/lecturer/materials', 3, TOP), 'history')
  assert.equal(backAction('/lecturer/sessions/abc/results', 1, TOP), 'history')
})

test('a side-menu page opened directly has no back arrow', () => {
  assert.equal(backAction('/lecturer/sessions', 0, TOP), null)
  assert.equal(backAction('/lecturer/sessions/', 0, TOP), null)
  assert.equal(backAction('/', 0, TOP), null)
})

test('a deeper page opened directly goes home', () => {
  assert.equal(backAction('/lecturer/sessions/abc/results', 0, TOP), 'home')
  assert.equal(backAction('/materials/xyz/review', 0, TOP), 'home')
})

test('the history index is read safely', () => {
  assert.equal(historyIndex({ idx: 2, key: 'k' }), 2)
  assert.equal(historyIndex(null), 0)
  assert.equal(historyIndex({ idx: 'x' }), 0)
  assert.equal(historyIndex(undefined), 0)
})
