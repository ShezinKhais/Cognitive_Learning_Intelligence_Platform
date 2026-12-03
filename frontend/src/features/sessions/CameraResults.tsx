import { useState } from 'react'

import { Tag } from '../../components/ui/primitives'
import {
  cameraFootnote,
  cameraMinutesLabel,
  cameraPercent,
  cameraSharedLabel,
  cameraVerdict,
  chartLayout,
  formatClock,
  type CameraMinute,
  type CameraSummary,
} from './camera'

/**
 * Whether the camera worked in a finished session, as class totals: how many
 * students shared one, how much of the time it found a face, and how much of
 * the time students were looking at the screen. Nobody is named.
 */
export default function CameraResults({ camera }: { camera: CameraSummary }) {
  const verdict = cameraVerdict(camera)
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Tag tone={verdict.tone}>{verdict.label}</Tag>
        <p className="text-sm text-muted-foreground">{verdict.detail}</p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Shared camera" value={cameraSharedLabel(camera)} hint="students" />
        <Stat label="Camera data" value={cameraMinutesLabel(camera)} hint="minutes, all students" />
        <Stat label="Face found" value={cameraPercent(camera.face_found_ratio)} hint="of camera time" />
        <Stat label="Looking at screen" value={cameraPercent(camera.gaze_on_screen_ratio)} hint="of camera time" />
      </dl>
      {camera.per_minute.length >= 2 ? (
        <MinuteChart minutes={camera.per_minute} />
      ) : camera.students_with_camera > 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          The minute-by-minute line appears when at least {camera.min_students} students shared a camera in the same minutes.
        </p>
      ) : null}
      <p className="mt-4 text-xs italic text-muted-foreground">{cameraFootnote(camera)}</p>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-bold text-foreground">{value}</dd>
      <dd className="text-xs text-muted-foreground">{hint}</dd>
    </div>
  )
}

const SERIES = [
  { key: 'face_found_ratio', label: 'Face found', colour: 'var(--chart-1)' },
  { key: 'gaze_on_screen_ratio', label: 'Looking at screen', colour: 'var(--chart-2)' },
] as const

const W = 640
const H = 180
const PAD = { left: 40, right: 12, top: 12, bottom: 24 }

function MinuteChart({ minutes }: { minutes: CameraMinute[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const innerW = W - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom
  // Each point sits at its real time; missing minutes leave a gap in the line.
  const layout = chartLayout(minutes)
  const x = (i: number) => PAD.left + layout.x[i] * innerW
  const y = (ratio: number) => PAD.top + (1 - ratio) * innerH
  const path = (key: (typeof SERIES)[number]['key']) => {
    let d = ''
    let open = false
    minutes.forEach((m, i) => {
      const value = m[key]
      if (value === null) {
        open = false
        return
      }
      d += `${open && !layout.breaks[i] ? 'L' : 'M'}${x(i).toFixed(1)} ${y(value).toFixed(1)} `
      open = true
    })
    return d.trim()
  }
  const shown = hover === null ? null : minutes[hover]

  return (
    <figure className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <figcaption className="text-sm font-semibold">Minute by minute, class average</figcaption>
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          {SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.colour }} aria-hidden />
              {s.label}
            </span>
          ))}
          <button type="button" className="underline underline-offset-2" onClick={() => setTable((t) => !t)}>
            {table ? 'Show chart' : 'Show as table'}
          </button>
        </div>
      </div>
      {table ? (
        <table className="mt-3 w-full text-left text-sm">
          <thead className="text-xs uppercase text-muted-foreground">
            <tr><th className="py-1">Minute</th><th>Cameras</th><th>Face found</th><th>Looking at screen</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {minutes.map((m) => (
              <tr key={m.minute}>
                <td className="py-1">{formatClock(m.minute)}</td>
                <td>{m.students}</td>
                <td>{cameraPercent(m.face_found_ratio)}</td>
                <td>{cameraPercent(m.gaze_on_screen_ratio)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="relative mt-3">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Class average face found and looking at screen, per minute. Use Show as table for the values."
            onMouseLeave={() => setHover(null)}
          >
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
                <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted-foreground)">
                  {Math.round(t * 100)}%
                </text>
              </g>
            ))}
            <text x={PAD.left} y={H - 6} fontSize={11} fill="var(--muted-foreground)">
              {formatClock(minutes[0].minute)}
            </text>
            <text x={W - PAD.right} y={H - 6} textAnchor="end" fontSize={11} fill="var(--muted-foreground)">
              {formatClock(minutes[minutes.length - 1].minute)}
            </text>
            {hover !== null && (
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--muted-foreground)" strokeWidth={1} />
            )}
            {SERIES.map((s) => (
              <path key={s.key} d={path(s.key)} fill="none" stroke={s.colour} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {/* A point with a gap on both sides has no line to sit on: draw it as a dot. */}
            {SERIES.map((s) =>
              minutes.map((m, i) => {
                const value = m[s.key]
                const joinsBefore = i > 0 && !layout.breaks[i] && minutes[i - 1][s.key] !== null
                const joinsAfter = i < minutes.length - 1 && !layout.breaks[i + 1] && minutes[i + 1][s.key] !== null
                return value === null || joinsBefore || joinsAfter ? null : (
                  <circle key={`${s.key}-${m.minute}`} cx={x(i)} cy={y(value)} r={3} fill={s.colour} />
                )
              }),
            )}
            {hover !== null &&
              SERIES.map((s) => {
                const value = minutes[hover][s.key]
                return value === null ? null : (
                  <circle key={s.key} cx={x(hover)} cy={y(value)} r={4} fill={s.colour} stroke="var(--card)" strokeWidth={2} />
                )
              })}
            {minutes.map((m, i) => {
              const left = i === 0 ? PAD.left : (x(i - 1) + x(i)) / 2
              const right = i === minutes.length - 1 ? W - PAD.right : (x(i) + x(i + 1)) / 2
              return (
                <rect
                  key={m.minute}
                  x={left}
                  y={PAD.top}
                  width={Math.max(1, right - left)}
                  height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
              )
            })}
          </svg>
          {shown && (
            <div
              className="pointer-events-none absolute top-0 rounded-md border border-border bg-card px-3 py-2 text-xs shadow-[var(--shadow-card)]"
              style={{ left: `${(x(hover!) / W) * 100}%`, transform: hover! > minutes.length / 2 ? 'translateX(-105%)' : 'translateX(5%)' }}
            >
              <p className="font-semibold text-foreground">{formatClock(shown.minute)} · {shown.students} cameras</p>
              {SERIES.map((s) => (
                <p key={s.key} className="mt-0.5 flex items-center gap-1.5 text-foreground">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.colour }} aria-hidden />
                  {s.label}: {cameraPercent(shown[s.key])}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  )
}
