import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cameraPercent,
  cameraSharedLabel,
  cameraVerdict,
  type CameraSummary,
} from '../src/features/sessions/camera.ts'

function camera(overrides: Partial<CameraSummary> = {}): CameraSummary {
  return {
    monitoring_enabled: true,
    students_total: 12,
    students_with_camera: 8,
    camera_minutes: 340,
    face_found_ratio: 0.92,
    gaze_on_screen_ratio: 0.78,
    verdict: 'worked',
    per_minute: [],
    ...overrides,
  }
}

test('a missing reading is no data, never 0%', () => {
  assert.equal(cameraPercent(null), 'No data')
  assert.equal(cameraPercent(undefined), 'No data')
  assert.equal(cameraPercent(Number.NaN), 'No data')
  assert.equal(cameraPercent(0), '0%')
  assert.equal(cameraPercent(0.916), '92%')
  assert.equal(cameraPercent(1.2), '100%')
})

test('the shared count reads as students out of the class', () => {
  assert.equal(cameraSharedLabel(camera()), '8 of 12')
})

test('each verdict has its own wording', () => {
  assert.equal(cameraVerdict(camera()).label, 'Camera worked')
  assert.equal(cameraVerdict(camera()).tone, 'good')
  const rarely = cameraVerdict(camera({ verdict: 'face_rarely_found' }))
  assert.equal(rarely.label, 'Faces rarely found')
  assert.match(rarely.detail, /lighting|placement/i)
})

test('no data says why: nobody shared, or monitoring was off', () => {
  const none = camera({ verdict: 'no_data', students_with_camera: 0, face_found_ratio: null })
  assert.match(cameraVerdict(none).detail, /No student shared/)
  assert.match(cameraVerdict({ ...none, monitoring_enabled: false }).detail, /monitoring was off/)
  assert.equal(cameraVerdict(none).tone, 'neutral')
})
