/**
 * Camera results for one session, as class totals for its lecturer. Nothing
 * here names a student. The camera is an optional extra in engagement only:
 * it never affects comprehension or marks.
 */
export type CameraVerdict = 'worked' | 'face_rarely_found' | 'no_data'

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
  camera_minutes: number
  face_found_ratio: number | null
  gaze_on_screen_ratio: number | null
  verdict: CameraVerdict
  per_minute: CameraMinute[]
}

export const CAMERA_FOOTNOTE =
  'Class totals only; no student is named. The camera is an optional extra in engagement estimates. It never affects comprehension or marks.'

/** A ratio as a whole percentage. No reading is "No data", never 0%. */
export function cameraPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return 'No data'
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
