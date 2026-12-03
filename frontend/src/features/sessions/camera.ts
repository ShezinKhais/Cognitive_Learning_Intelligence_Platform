/**
 * Camera results for one session, as class totals for its lecturer. Nothing
 * here names a student. The camera is an optional extra in engagement only:
 * it never affects comprehension or marks.
 */
export type CameraVerdict = 'worked' | 'face_rarely_found' | 'too_little_data' | 'no_data'

export interface CameraMinute {
  minute: string
  students: number
  face_found_ratio: number | null
  gaze_on_screen_ratio: number | null
}

export interface CameraSummary {
  monitoring_enabled: boolean
  students_total: number
  students_with_camera: number
  /** The fewest students behind any figure built from readings. */
  min_students: number
  camera_minutes: number | null
  face_found_ratio: number | null
  gaze_on_screen_ratio: number | null
  verdict: CameraVerdict
  per_minute: CameraMinute[]
}

export function cameraFootnote(camera: CameraSummary): string {
  return `Class totals only; no student is named. A figure is shown only when at least ${camera.min_students} students contributed to it. The camera is an optional extra in engagement estimates. It never affects comprehension or marks.`
}

/** A ratio as a whole percentage. A figure not shown is "Not shown", never 0%. */
export function cameraPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return 'Not shown'
  return `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`
}

export function cameraVerdict(camera: CameraSummary): { label: string; detail: string; tone: 'good' | 'mixed' | 'neutral' } {
  if (camera.verdict === 'worked') {
    return { label: 'Camera worked', detail: 'Cameras that were shared could usually see a face.', tone: 'good' }
  }
  if (camera.verdict === 'face_rarely_found') {
    return {
      label: 'Faces rarely found',
      detail: 'Cameras were on, but rarely found a face. Lighting or camera placement may need a look.',
      tone: 'mixed',
    }
  }
  if (camera.verdict === 'too_little_data') {
    return {
      label: 'Too little data',
      detail: `Too little camera data to say whether it worked: fewer than ${camera.min_students} students shared a camera, or faces were looked for too briefly.`,
      tone: 'neutral',
    }
  }
  return {
    label: 'No camera data',
    detail: camera.monitoring_enabled
      ? 'No student shared a camera in this session.'
      : 'Engagement monitoring was off for this session, so no camera readings were kept.',
    tone: 'neutral',
  }
}

export function cameraSharedLabel(camera: CameraSummary): string {
  return `${camera.students_with_camera} of ${camera.students_total}`
}

/** A minute as a local clock time, e.g. 10:42. */
export function formatClock(iso: string): string {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? 'time unknown' : at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Whole minutes of camera data, or "Not shown" when too few students. */
export function cameraMinutesLabel(camera: CameraSummary): string {
  return camera.camera_minutes === null ? 'Not shown' : `${camera.camera_minutes}`
}

/** Whether a session has ended, so its camera results can be shown. */
export function cameraResultsReady(status: string | undefined): boolean {
  return status === 'ended' || status === 'cancelled'
}

const MINUTE_MS = 60_000

/**
 * Where each minute sits on the chart: x from 0 to 1 by its real time, and
 * which points start a new line because minutes are missing before them.
 */
export function chartLayout(minutes: CameraMinute[]): { x: number[]; breaks: boolean[] } {
  const times = minutes.map((m) => Date.parse(m.minute))
  const first = times[0] ?? 0
  const span = (times[times.length - 1] ?? first) - first
  return {
    x: times.map((t) => (span > 0 ? (t - first) / span : 0.5)),
    breaks: times.map((t, i) => i === 0 || t - times[i - 1] > MINUTE_MS),
  }
}
