import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cameraFootnote,
  cameraMinutesLabel,
  cameraPercent,
  cameraResultsReady,
  cameraSharedLabel,
  cameraVerdict,
  chartLayout,
  type CameraMinute,
  type CameraSummary,
} from '../src/features/sessions/camera.ts'

function camera(overrides: Partial<CameraSummary> = {}): CameraSummary {
  return {
    monitoring_enabled: true,
    students_total: 12,
    students_with_camera: 8,
    min_students: 3,
    camera_minutes: 340,
    face_found_ratio: 0.92,
    gaze_on_screen_ratio: 0.78,
    verdict: 'worked',
    per_minute: [],
    ...overrides,
  }
}

function at(minute: number): CameraMinute {
  return {
    minute: new Date(Date.UTC(2026, 11, 3, 10, minute)).toISOString(),
    students: 3,
    face_found_ratio: 1,
    gaze_on_screen_ratio: 0.8,
  }
}

test('a figure not shown reads as Not shown, never 0%', () => {
  assert.equal(cameraPercent(null), 'Not shown')
  assert.equal(cameraPercent(undefined), 'Not shown')
  assert.equal(cameraPercent(Number.NaN), 'Not shown')
  assert.equal(cameraPercent(0), '0%')
  assert.equal(cameraPercent(0.916), '92%')
  assert.equal(cameraPercent(1.2), '100%')
  assert.equal(cameraMinutesLabel(camera({ camera_minutes: null })), 'Not shown')
  assert.equal(cameraMinutesLabel(camera()), '340')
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
  const little = cameraVerdict(camera({ verdict: 'too_little_data', students_with_camera: 1 }))
  assert.equal(little.label, 'Too little data')
  assert.match(little.detail, /fewer than 3 students/)
})

test('no data says why: nobody shared, or monitoring was off', () => {
  const none = camera({ verdict: 'no_data', students_with_camera: 0, face_found_ratio: null })
  assert.match(cameraVerdict(none).detail, /No student shared/)
  assert.match(cameraVerdict({ ...none, monitoring_enabled: false }).detail, /monitoring was off/)
  assert.equal(cameraVerdict(none).tone, 'neutral')
})

test('the footnote states the minimum number of students', () => {
  assert.match(cameraFootnote(camera({ min_students: 3 })), /at least 3 students/)
})

test('camera results are ready only after the session', () => {
  assert.equal(cameraResultsReady('ended'), true)
  assert.equal(cameraResultsReady('cancelled'), true)
  for (const status of ['prepared', 'active', 'ending', undefined]) {
    assert.equal(cameraResultsReady(status), false)
  }
})

test('the chart places minutes by their real time, not their index', () => {
  const { x } = chartLayout([at(0), at(1), at(10)])
  assert.deepEqual(x, [0, 0.1, 1])
})

test('the chart breaks the line where minutes are missing', () => {
  const { breaks } = chartLayout([at(0), at(1), at(5), at(6)])
  assert.deepEqual(breaks, [true, false, true, false])
})

test('a single minute sits in the middle of the chart', () => {
  assert.deepEqual(chartLayout([at(3)]).x, [0.5])
})
