import { Camera, ChevronDown, Crosshair, Info, Mic, Power, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { getCurrentUser, recordConsent } from '../../api'
import { calibrateCamera, startCamera, startMicrophone, type CalibrationResult } from './localSensors'
import { awayDurationSeconds, nextAwayStart } from './awayDuration'
import { readCaptureConsent } from './captureConsent'
import { useCameraPolicy } from './useCameraPolicy'
import { useAttentionReporter } from './useAttentionReporter'
import { useLocalSensor } from './useLocalSensor'
import type { AttentionSummary, FaceObservation } from './signals'

type Sensor = 'camera' | 'microphone'
const unknownFace: FaceObservation = { face: null, forward: null, head: 'unavailable' }

export function AttentionControls({ enabled, onSignal, consentRejected, showControls = true }: {
  enabled: boolean
  showControls?: boolean
  onSignal: (value: AttentionSummary) => boolean
  consentRejected: number
}) {
  const [choice, setChoice] = useState({ camera: false, microphone: false })
  const [savedConsent, setSavedConsent] = useState({ monitoring: false, camera: false, microphone: false })
  const [savingConsent, setSavingConsent] = useState(false)
  const [message, setMessage] = useState('')
  // The panel is one line until the student opens it. A student who chose
  // the indicators at sign-in never needs to: they start by themselves.
  const [open, setOpen] = useState(false)
  const optionsId = useId()
  const awayStart = useRef<number | null>(null)
  const lastFaceObservationAt = useRef<number | null>(null)
  const lastForward = useRef<boolean | null>(null)
  const [awaySeconds, setAwaySeconds] = useState<number | null>(null)
  const [calibration, setCalibration] = useState<'none' | 'running' | CalibrationResult>('none')
  const {
    status: cameraStatus, latest: face, start: enableCamera, stop: stopCamera,
    drain: drainCamera, isActive: cameraActive,
    startedAt: cameraStartedAt, isStartingOrActive: cameraStartingOrActive,
  } = useLocalSensor('Camera', startCamera, unknownFace, 40, setMessage)
  const {
    status: microphoneStatus, latest: speaking, start: enableMicrophone, stop: stopMicrophone,
    drain: drainMicrophone, isActive: microphoneActive,
    startedAt: microphoneStartedAt, isStartingOrActive: microphoneStartingOrActive,
  } = useLocalSensor<boolean | null>('Microphone', startMicrophone, null, 200, setMessage)
  // Local-only timer. Missing or stale observations never count as away.
  useEffect(() => {
    if (!enabled || cameraStatus !== 'on') {
      awayStart.current = null
      lastFaceObservationAt.current = null
      lastForward.current = null
      setAwaySeconds(null)
      return
    }

    if (face.forward === null) {
      lastFaceObservationAt.current = null
      lastForward.current = null
      awayStart.current = null
      setAwaySeconds(null)
      return
    }

    const now = performance.now()
    lastFaceObservationAt.current = now
    lastForward.current = face.forward
    awayStart.current = nextAwayStart(awayStart.current, face.forward, now)
    setAwaySeconds(face.forward === true ? 0 : awayDurationSeconds(awayStart.current, now))
  }, [enabled, cameraStatus, face])

  useEffect(() => {
    if (!enabled || cameraStatus !== 'on') return

    const timer = window.setInterval(() => {
      const now = performance.now()
      if (
        lastFaceObservationAt.current === null ||
        now - lastFaceObservationAt.current >= 2000
      ) {
        awayStart.current = null
        setAwaySeconds(null)
        return
      }

      setAwaySeconds(lastForward.current === true ? 0 : awayDurationSeconds(awayStart.current, now))
    }, 250)

    return () => window.clearInterval(timer)
  }, [enabled, cameraStatus])
  const enabledNow = useRef(enabled)
  enabledNow.current = enabled
  const stopped = useRef(0)
  const invalidatePending = useCallback(() => { enabledNow.current = false; ++stopped.current }, [])
  useEffect(() => {
    enabledNow.current = enabled
    return invalidatePending
  }, [enabled, invalidatePending])
  const { policy: cameraPolicy, current: policyRef, check: checkCameraPolicy } = useCameraPolicy(stopCamera)
  const stopAll = useCallback(() => { ++stopped.current; stopCamera(); stopMicrophone() }, [stopCamera, stopMicrophone])
  const refuseSignal = useCallback(() => {
    stopAll()
    setMessage('This session is not accepting indicators. Local sensing has stopped.')
  }, [stopAll])
  useAttentionReporter(
    enabled, cameraActive, cameraStartedAt, drainCamera,
    microphoneActive, microphoneStartedAt, drainMicrophone, onSignal, refuseSignal,
  )

  const enable = useCallback(async (sensor: Sensor) => {
    if (!enabled || !savedConsent.monitoring || !savedConsent[sensor]) return
    const attempt = stopped.current
    setMessage('')
    try {
      const [user, cameraAllowed] = await Promise.all([
        readCaptureConsent(), sensor === 'camera' ? checkCameraPolicy() : Promise.resolve(true),
      ])
      if (!enabledNow.current || document.hidden || attempt !== stopped.current) return
      if (!user.consents.includes('engagement_monitoring') || !user.consents.includes(sensor)) {
        stopAll()
        setSavedConsent(previous => ({ ...previous, monitoring: false }))
        setMessage('Consent is no longer available. Sensors remain off.')
        return
      }
      if (sensor === 'camera' && (!cameraAllowed || policyRef.current !== 'allowed')) return
      if (sensor === 'camera') await enableCamera()
      else await enableMicrophone()
    } catch {
      if (!enabledNow.current || document.hidden || attempt !== stopped.current) return
      stopAll()
      setMessage('Consent could not be verified. Sensors remain off.')
    }
  }, [enabled, savedConsent, checkCameraPolicy, policyRef, enableCamera, enableMicrophone, stopAll])

  // A student who agreed on the consent page, or here in an earlier class,
  // is not asked again: their choices are ticked and saved, and the devices
  // they agreed to start by themselves once the class is live. The browser
  // still asks for permission the first time. Stopping one keeps it stopped
  // for the rest of this visit.
  const [given, setGiven] = useState<{ camera: boolean; microphone: boolean } | null>(null)
  const autoStarted = useRef(false)
  useEffect(() => {
    let cancelled = false
    // Cached identity only pre-fills choices; enable() verifies fresh consent before capture.
    Promise.all([getCurrentUser(), checkCameraPolicy()]).then(
      ([user, cameraAllowed]) => {
        if (cancelled) return
        const consents = {
          monitoring: user.consents.includes('engagement_monitoring'),
          camera: user.consents.includes('camera'),
          microphone: user.consents.includes('microphone'),
        }
        setSavedConsent(consents)
        const devices = { camera: consents.monitoring && consents.camera && cameraAllowed,
          microphone: consents.monitoring && consents.microphone }
        setChoice(devices)
        setGiven(devices)
      },
      () => {},
    )
    return () => { cancelled = true }
  }, [checkCameraPolicy])
  useEffect(() => {
    if (!enabled || !given || autoStarted.current || document.hidden || cameraPolicy === 'checking') return
    autoStarted.current = true
    if (given.camera) void enable('camera')
    if (given.microphone) void enable('microphone')
  }, [enabled, given, enable, cameraPolicy])

  useEffect(() => {
    if (!consentRejected) return
    autoStarted.current = true
    stopAll()
    setSavedConsent(previous => ({ ...previous, monitoring: false }))
    setMessage('The session did not accept monitoring consent. Local sensing has stopped. Save your opt-in again before retrying.')
  }, [consentRejected, stopAll])

  useEffect(() => {
    if (!enabled) stopAll()
    const hide = () => { if (document.hidden) { autoStarted.current = true; stopAll() } }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stopAll)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stopAll)
    }
  }, [enabled, stopAll])

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let checking = false
    const capturing = () => cameraStartingOrActive() || microphoneStartingOrActive()
    const timer = setInterval(async () => {
      void checkCameraPolicy()
      if (checking || !capturing()) return
      checking = true
      const attempt = stopped.current
      try {
        const user = await readCaptureConsent()
        if (disposed || attempt !== stopped.current || !capturing()) return
        if (!user.consents.includes('engagement_monitoring')) {
          autoStarted.current = true
          setSavedConsent(previous => ({ ...previous, monitoring: false }))
          stopAll(); setMessage('Monitoring consent is unavailable. Sensors have stopped.'); return
        }
        for (const sensor of ['camera', 'microphone'] as const) {
          if (!user.consents.includes(sensor)) {
            setSavedConsent(previous => ({ ...previous, [sensor]: false }))
            if (sensor === 'camera') stopCamera()
            else stopMicrophone()
          }
        }
      } catch {
        if (!disposed && attempt === stopped.current && capturing()) {
          autoStarted.current = true
          stopAll()
          setSavedConsent(previous => ({ ...previous, monitoring: false }))
          setMessage('Consent could not be verified. Sensors have stopped; save your opt-in again before retrying.')
        }
      } finally { checking = false }
    }, 5000)
    return () => { disposed = true; clearInterval(timer) }
  }, [enabled, stopCamera, stopMicrophone, stopAll, checkCameraPolicy, cameraStartingOrActive, microphoneStartingOrActive])

  useEffect(() => {
    if (cameraPolicy === 'allowed' || cameraPolicy === 'checking') return
    setChoice(previous => ({ ...previous, camera: false }))
    setGiven(previous => previous ? { ...previous, camera: false } : null)
  }, [cameraPolicy])

  async function saveOptIn() {
    if (!enabled || savingConsent || (!choice.camera && !choice.microphone)) return
    setSavingConsent(true)
    setMessage('')
    try {
      await recordConsent('engagement_monitoring', true)
      if (choice.camera && policyRef.current === 'allowed') await recordConsent('camera', true)
      if (choice.microphone) await recordConsent('microphone', true)
      setSavedConsent(previous => ({
        monitoring: true,
        camera: previous.camera || choice.camera,
        microphone: previous.microphone || choice.microphone,
      }))
      setMessage('Choice saved. Press Turn on to start.')
    } catch {
      setMessage('Opt-in could not be saved. No device was started.')
    } finally {
      setSavingConsent(false)
    }
  }



  // A new camera start forgets the old calibration, as the worker does.
  useEffect(() => { if (cameraStatus !== 'on') setCalibration('none') }, [cameraStatus])
  function startCalibration() {
    if (calibrateCamera(setCalibration)) setCalibration('running')
  }
  // Every student calibrates: it starts as soon as the camera is on. Until it
  // succeeds, only the direction of the head is used (signals.ts, gazeFor).
  useEffect(() => {
    if (cameraStatus === 'on' && calibration === 'none') startCalibration()
  }, [cameraStatus, calibration])

  const running = cameraStatus === 'on' || microphoneStatus === 'on'
  const pending = cameraStatus === 'starting' || microphoneStatus === 'starting'
  const selectedConsented = savedConsent.monitoring &&
    (!choice.camera || cameraPolicy === 'allowed') &&
    (!choice.camera || savedConsent.camera) &&
    (!choice.microphone || savedConsent.microphone)
  const sensing = running ? 'Local sensing active — raw media is not uploaded'
    : pending ? 'Starting — your device may be active while models load' : 'Local sensing off'
  const statusOf = (sensor: Sensor) => sensor === 'camera' ? cameraStatus : microphoneStatus
  const agreed = savedConsent.monitoring && (savedConsent.camera || savedConsent.microphone)
  function startAgreed() {
    if (savedConsent.camera) void enable('camera')
    if (savedConsent.microphone) void enable('microphone')
  }
  if (!showControls) return null

  return (
    <section aria-label="Optional local indicators"
      className="mt-5 rounded-xl border border-border bg-card px-4 py-3 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ShieldCheck aria-hidden="true" size={18} className="shrink-0 text-info" />
        <h2 className="text-sm font-semibold">Camera and microphone indicators</h2>
        <p role="status" className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground">
          <span aria-hidden="true" className={`size-2 rounded-full ${running ? 'bg-success' : pending ? 'bg-warning' : 'bg-muted-foreground'}`} />
          {sensing}
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {(running || pending) ? (
            <button type="button" onClick={stopAll}
              className="rounded-lg border border-border px-3 py-1.5 text-sm font-semibold hover:bg-muted">
              Stop indicators
            </button>
          ) : agreed && (
            <button type="button" disabled={!enabled} onClick={startAgreed}
              className="rounded-lg border border-border px-3 py-1.5 text-sm font-semibold hover:bg-muted disabled:opacity-50">
              Start indicators
            </button>
          )}
          <button type="button" aria-expanded={open} aria-controls={optionsId} onClick={() => setOpen(value => !value)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            {open ? 'Hide options' : 'Show options'}
            <ChevronDown aria-hidden="true" size={15} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
      {cameraPolicy !== 'allowed' && <p role="status" className="mt-2 text-sm text-muted-foreground">
        {cameraPolicy === 'blocked' ? 'Your approved camera-off accommodation is active. The camera stays off.'
          : cameraPolicy === 'checking' ? 'Checking camera permission policy before using the camera…'
          : 'Camera policy could not be verified. The camera stays off until a fresh check succeeds.'}
      </p>}
      {message && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          <Info aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-warning" />
          <span>{message}</span>
        </p>
      )}

      <div id={optionsId} hidden={!open} className="mt-3 border-t border-border pt-3">
      <p className="text-sm text-muted-foreground">
        Optional. Your camera and microphone stay on this device; only a short summary is shared every
        five seconds. Neither device is required. Saved choices may start automatically when the class is live.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {(['camera', 'microphone'] as const).map(sensor => {
          const Icon = sensor === 'camera' ? Camera : Mic
          const deviceStatus = statusOf(sensor)
          return (
            <label key={sensor}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-muted/50 has-[:checked]:border-info has-[:checked]:bg-info/5">
              <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--info)]" checked={choice[sensor]}
                disabled={savingConsent || deviceStatus === 'on' || deviceStatus === 'starting' || (sensor === 'camera' && cameraPolicy !== 'allowed')}
                onChange={event => setChoice(previous => ({ ...previous, [sensor]: event.target.checked }))} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon aria-hidden="true" size={16} className="shrink-0 text-info" />
                  I opt in to {sensor} indicators
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {sensor === 'camera'
                    ? 'Whether a face is in view and roughly facing the screen.'
                    : 'Whether you are speaking. No words are heard or kept.'}
                </span>
              </span>
              <DevicePill status={deviceStatus} />
            </label>
          )
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={!enabled || savingConsent || pending || running || (!choice.camera && !choice.microphone)}
          onClick={() => { void saveOptIn() }}
          className="rounded-lg border border-border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50">
          {savingConsent ? 'Saving…' : 'Save my choice'}
        </button>
        <button type="button" disabled={!enabled || savingConsent || !selectedConsented || pending || (!choice.camera && !choice.microphone)}
          onClick={() => { if (choice.camera) void enable('camera'); if (choice.microphone) void enable('microphone') }}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          <Power aria-hidden="true" size={15} />
          Turn on
        </button>
        <button type="button" onClick={() => { autoStarted.current = true; stopAll() }}
          className="rounded-lg border border-border px-4 py-2 text-sm font-semibold hover:bg-muted">Turn everything off</button>
        {running && (['camera', 'microphone'] as const).filter(sensor => statusOf(sensor) === 'on').map(sensor => (
          <button key={sensor} type="button" onClick={() => { ++stopped.current; if (sensor === 'camera') stopCamera(); else stopMicrophone() }}
            className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted">Stop {sensor}</button>
        ))}
      </div>
      <p className="mt-2 text-xs text-foreground">Camera: {cameraStatus}. Microphone: {microphoneStatus}.</p>

      {(cameraStatus === 'on' || microphoneStatus === 'on') && (
        <div className="mt-4 rounded-lg bg-muted/60 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground">What your device sees right now</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {cameraStatus === 'on' && <>
              <Chip good={face.face} label={`Face: ${face.face === null ? 'unavailable' : face.face ? 'detected' : 'not detected'}`} />
              <Chip good={face.head === 'unavailable' ? null : face.head === 'forward'} label={`Head: ${face.head}`} />
              <Chip good={face.forward} label={`Gaze: ${face.forward === null ? 'unavailable' : face.forward ? 'facing the screen' : 'away from the screen'}`} />
            </>}
            {microphoneStatus === 'on' && (
              <Chip good={speaking === null ? null : true} label={`Voice: ${speaking === null ? 'unavailable' : speaking ? 'speaking' : 'quiet'}`} />
            )}
          </div>
          {cameraStatus === 'on' && (
            <div className="mt-3 border-t border-border pt-3">
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={calibration === 'running'} onClick={startCalibration}
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-60">
                  <Crosshair aria-hidden="true" size={15} />
                  {calibration === 'running' ? 'Look at the screen…' : calibration === 'done' ? 'Calibrate again' : 'Try again: look at the screen for 3 seconds'}
                </button>
                <span className="text-sm text-foreground">
                  {calibration === 'done' && 'Calibrated to where you look. Only the offsets are kept, on this device.'}
                  {calibration === 'failed' && 'That did not work: your face was not clearly facing the screen. Until it does, only the direction of your head is used.'}
                  {calibration === 'timeout' && 'The camera stopped sending pictures, so calibration did not finish. Until it does, only the direction of your head is used.'}
                  {calibration === 'none' && 'Calibrating to where you look, so your camera position is taken into account.'}
                  {calibration === 'running' && 'Calibrating: keep looking at the middle of the screen for 3 seconds.'}
                </span>
              </div>
              {calibration === 'running' && (
                <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-card">
                  <div className="animate-fill-3s h-full rounded-full bg-info" />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {cameraStatus === 'on' && (
        <p className="mt-3 text-sm" aria-live="off">
          Continuous camera-away estimate:{' '}
          {awaySeconds === null ? 'unavailable' : `${awaySeconds} seconds`}
        </p>
      )}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-foreground underline underline-offset-2">What is shared, and what is not</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Shared every five seconds: whether a face was present, the share of time facing the screen, and whether you spoke.</li>
          <li>Never shared or stored: video, audio, images, face measurements or what you said.</li>
          <li>These are rough estimates. They do not prove attention or understanding.</li>
          <li>Leaving the camera off, or turning it off at any time, never counts against you.</li>
          <li>Sensing stops when you leave, hide this page, or disconnect, and never restarts on its own. Turning it off does not change your saved choice.</li>
        </ul>
      </details>
      </div>
      {!enabled && <p className="mt-3 text-sm text-muted-foreground">Available while connected to an active, unpaused session.</p>}
    </section>
  )
}

// Colour is only in the dot; the words carry the meaning and stay high-contrast.
const DOT = { good: 'bg-success', warn: 'bg-warning', bad: 'bg-critical', none: 'bg-muted-foreground' } as const

function DevicePill({ status }: { status: 'off' | 'starting' | 'on' | 'unavailable' }) {
  const dot = { on: DOT.good, starting: DOT.warn, unavailable: DOT.bad, off: DOT.none }[status]
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-xs font-semibold text-foreground">
      <span className={`size-1.5 rounded-full ${dot}`} />{status}
    </span>
  )
}

function Chip({ good, label }: { good: boolean | null; label: string }) {
  const dot = good === null ? DOT.none : good ? DOT.good : DOT.warn
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />{label}
    </span>
  )
}
