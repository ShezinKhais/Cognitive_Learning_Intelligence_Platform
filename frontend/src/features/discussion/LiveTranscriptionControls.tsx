import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { apiAuthenticatedRequest, getCurrentUser } from '../../api'
import { buttonStyles } from '../../components/ui/button'
import { pcmWav } from './liveMicrophone'

interface Status {
  configured: boolean
  running: boolean
  session_running: boolean
  capture_id: string | null
  language: string
}
interface Capture {
  id: string
  stream: MediaStream
  context: AudioContext
  source: MediaStreamAudioSourceNode
  node: AudioWorkletNode
  abort: AbortController
  queue: { samples: Float32Array; started: number; sequence: number }[]
  working: boolean
  sequence: number
  epoch: number
}

function isHidden() { return document.visibilityState === 'hidden' }

// Two things are kept in this browser, both under the signed-in lecturer:
// - the confirmation for one class, so a reload of that class's page keeps
//   it. Any stop clears it, so a stopped capture never restarts by itself.
// - a preference, on unless turned off, to start transcribing by itself once
//   the class is live and confirmed. It never stands in for the confirmation.
const PREFIX = 'clip.liveTranscription'
function read(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch { /* storage unavailable: confirm on every page */ }
}
const confirmationKey = (user: string, session: string) => `${PREFIX}.confirmed.${user}.${session}`
const autoStartKey = (user: string) => `${PREFIX}.autoStart.${user}`

export default function LiveTranscriptionControls({ sessionId, onUpdate, onRunningChange }: {
  sessionId: string
  onUpdate?: () => void
  onRunningChange?: (running: boolean) => void
}) {
  const [status, setStatus] = useState<Status | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [armed, setArmed] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [autoStart, setAutoStart] = useState(true)
  const userRef = useRef<string | null>(null)
  userRef.current = userId
  // Who is signed in, so what is kept belongs to this lecturer only. Until it
  // is known, nothing is read or kept.
  useEffect(() => {
    let current = true
    getCurrentUser().then(user => {
      if (!current) return
      setUserId(user.id)
      const auto = read(autoStartKey(user.id)) !== 'false'
      setAutoStart(auto)
      if (read(confirmationKey(user.id, sessionId)) === 'true') {
        setConfirmed(true)
        setArmed(auto)
      }
    }).catch(() => {})
    return () => { current = false }
  }, [sessionId])
  const [background, setBackground] = useState(false)
  const backgroundAllowed = useRef(false)
  backgroundAllowed.current = background
  const [phase, setPhase] = useState<'off' | 'starting' | 'recording'>('off')
  useEffect(() => {
    onRunningChange?.(phase === 'recording')
    return () => onRunningChange?.(false)
  }, [phase, onRunningChange])
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<string | null>(null)
  const capture = useRef<Capture | null>(null)
  const starting = useRef<{ stream?: MediaStream; context?: AudioContext; abort: AbortController } | null>(null)
  const attempt = useRef(0)
  const refresh = useRef(onUpdate)
  refresh.current = onUpdate
  const path = `/sessions/${sessionId}/live-transcription`

  const release = useCallback((item: Capture) => {
    item.abort.abort(); item.queue = []
    item.node.port.onmessage = null
    item.source.disconnect(); item.node.disconnect()
    item.stream.getTracks().forEach(track => track.stop())
    void item.context.close().catch(() => {})
    void apiAuthenticatedRequest(`${path}/${item.id}/stop`, { method: 'POST', keepalive: true }).catch(() => {})
  }, [path])

  const cancelStarting = useCallback(() => {
    attempt.current++
    const pending = starting.current
    starting.current = null
    pending?.abort.abort()
    pending?.stream?.getTracks().forEach(track => track.stop())
    if (pending?.context) void pending.context.close().catch(() => {})
  }, [])

  const releaseActive = useCallback(() => {
    const item = capture.current
    capture.current = null
    if (item) release(item)
  }, [release])

  const stop = useCallback((message?: string) => {
    const capturing = Boolean(capture.current || starting.current)
    cancelStarting()
    releaseActive()
    // A stopped capture, by hand, by hiding the page or by leaving it, needs
    // a fresh confirmation to restart, here or after reopening this class. A
    // confirmation given before class survives a reload, since nothing ran.
    if (capturing && userRef.current) write(confirmationKey(userRef.current, sessionId), null)
    setPhase('off'); setConfirmed(false); setArmed(false)
    if (message) setError(message)
    refresh.current?.()
  }, [cancelStarting, releaseActive, sessionId])

  useEffect(() => {
    let stopped = false
    let pending = false
    let statusAbort: AbortController | null = null
    const check = async () => {
      if (pending) return
      pending = true
      const captureAtRequest = capture.current?.id
      const generation = attempt.current
      const abort = new AbortController()
      statusAbort = abort
      const timeout = window.setTimeout(() => abort.abort(), 10_000)
      try {
        const found = await apiAuthenticatedRequest<Status>(path, { signal: abort.signal })
        if (stopped || attempt.current !== generation || capture.current?.id !== captureAtRequest) return
        setStatus(found)
        if ((!found.session_running || !found.configured) && starting.current || (capture.current && (!found.session_running || !found.configured || found.capture_id !== capture.current.id))) {
          stop('Live transcription stopped because the class or capture is no longer running.')
        }
      } catch {
        if (!stopped && attempt.current === generation && capture.current?.id === captureAtRequest) {
          setError('Could not check the class transcription status. Retry when the connection returns.')
          if (capture.current || starting.current) stop()
        }
      } finally { window.clearTimeout(timeout); if (statusAbort === abort) statusAbort = null; pending = false }
    }
    void check()
    const timer = window.setInterval(() => void check(), 3000)
    const hidden = () => {
      if (!isHidden()) { void check(); return }
      if ((capture.current || starting.current) && !backgroundAllowed.current) {
        stop('Transcription stopped when this tab was hidden. Restart explicitly when ready.')
      }
    }
    const pagehide = () => stop()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', pagehide)
    return () => {
      stopped = true
      statusAbort?.abort()
      // Leaving the page ends a capture just as Stop does, so the class does
      // not start again by itself when it is reopened.
      const capturing = Boolean(capture.current || starting.current)
      cancelStarting()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', pagehide)
      releaseActive()
      if (capturing && userRef.current) write(confirmationKey(userRef.current, sessionId), null)
    }
    // Capture is tied to this session and must not restart on ordinary renders.
  }, [path, sessionId, cancelStarting, releaseActive, stop])

  async function drain(item: Capture) {
    if (item.working) return
    item.working = true
    try {
      while (capture.current === item && item.queue.length) {
        const chunk = item.queue.shift()!
        const start = new Date(item.epoch + chunk.started * 1000).toISOString()
        const url = `${path}/${item.id}/chunks/${chunk.sequence}?started_at=${encodeURIComponent(start)}`
        await apiAuthenticatedRequest(url, {
          method: 'POST', headers: { 'Content-Type': 'audio/wav' },
          body: pcmWav(chunk.samples), signal: item.abort.signal,
        })
        if (capture.current !== item) return
        setLast(new Date().toLocaleTimeString())
        refresh.current?.()
      }
    } catch (caught) {
      if (!item.abort.signal.aborted && capture.current === item) stop(caught instanceof Error ? caught.message : 'Transcription failed. Check the server and restart.')
    } finally { item.working = false }
  }

  async function start() {
    if (isHidden() || !confirmed || starting.current || phase !== 'off' || !status?.configured || !status.session_running || status.running) return
    const generation = ++attempt.current
    const pending = { abort: new AbortController() } as { stream?: MediaStream; context?: AudioContext; abort: AbortController }
    starting.current = pending
    setArmed(false)
    setPhase('starting'); setError(null)
    let stream: MediaStream | undefined
    let context: AudioContext | undefined
    let id: string | undefined
    let setupTimer: number | undefined
    try {
      if (!isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode || !window.AudioContext) throw new Error('Use a supported browser over HTTPS or localhost for lecturer microphone transcription.')
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true }, video: false })
      pending.stream = stream
      setupTimer = window.setTimeout(() => {
        if (attempt.current === generation) stop('Microphone setup timed out. Capture stopped; check the connection and retry.')
      }, 15_000)
      if (attempt.current !== generation || (isHidden() && !backgroundAllowed.current)) throw new Error('Capture was cancelled before it started.')
      try { context = new AudioContext({ sampleRate: 16000 }) }
      catch { context = new AudioContext() }
      pending.context = context
      await context.audioWorklet.addModule('/live-transcription/capture.worklet.js')
      const lease = await apiAuthenticatedRequest<Status>(`${path}/start`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: pending.abort.signal,
        body: JSON.stringify({ automatic_sharing_confirmed: true }),
      })
      id = lease.capture_id ?? undefined
      if (!id || attempt.current !== generation || (isHidden() && !backgroundAllowed.current)) throw new Error('Live capture was cancelled before it started.')
      const source = context.createMediaStreamSource(stream)
      const node = new AudioWorkletNode(context, 'lecture-capture')
      const item: Capture = { id, stream, context, source, node, abort: new AbortController(), queue: [], working: false, sequence: 0, epoch: Date.now() - context.currentTime * 1000 }
      capture.current = item
      starting.current = null
      node.port.onmessage = event => {
        if (capture.current !== item) return
        if (item.queue.length >= 2) { stop('The speech processor cannot keep up. Transcription stopped; use a faster model or server before restarting.'); return }
        item.queue.push({ ...event.data, sequence: item.sequence++ })
        void drain(item)
      }
      stream.getTracks().forEach(track => { track.onended = () => { if (capture.current === item) stop('Microphone disconnected. Restart when ready.') } })
      source.connect(node); node.connect(context.destination)
      await context.resume()
      if (attempt.current !== generation || capture.current !== item) return
      setStatus(lease); setPhase('recording')
      refresh.current?.()
    } catch (caught) {
      if (starting.current === pending) starting.current = null
      if (capture.current?.id === id && capture.current) { const item = capture.current; capture.current = null; release(item) }
      else {
        stream?.getTracks().forEach(track => track.stop())
        if (context) void context.close().catch(() => {})
        if (id) void apiAuthenticatedRequest(`${path}/${id}/stop`, { method: 'POST', keepalive: true }).catch(() => {})
      }
      if (attempt.current === generation) {
        setPhase('off')
        const message = caught instanceof Error ? caught.message : 'Microphone transcription could not start.'
        setError(window.self !== window.top && caught instanceof DOMException && caught.name === 'NotAllowedError'
          ? `${message} Allow microphone access in Teams, or start capture from the C.L.I.P web app.`
          : message)
      }
    } finally { if (setupTimer !== undefined) window.clearTimeout(setupTimer) }
  }

  const startWhenArmed = useEffectEvent(start)
  useEffect(() => {
    if (armed && confirmed && status?.configured && status.session_running && !status.running) {
      void startWhenArmed()
    }
  }, [armed, confirmed, status])

  return <section className="space-y-3 rounded-lg border border-border p-4" aria-label="Live lecturer transcription">
    <h3 className="font-semibold">Live microphone → student catch-up</h3>
    <p className="text-sm">Captures your microphone, including other speech it picks up nearby. It does not capture every Teams participant. Short audio chunks go to the C.L.I.P server for local speech recognition; no audio recording is saved.</p>
    <p className="text-sm">Recognized text is shared automatically with enrolled students and their chatbot, labelled unreviewed. Pause before private discussion. You can correct or remove text below. Recognition can be wrong or incomplete.</p>
    {status && !status.configured && <p>Administrator setup is required: install a local speech model and enable live transcription.</p>}
    {status?.configured && !status.session_running && <p>Confirm before the class starts to start transcription automatically when it goes live.</p>}
    {error && <p role="alert">{error}</p>}
    {phase === 'off' && status?.running && status.capture_id && <button type="button" className="underline" onClick={() => {
      void apiAuthenticatedRequest(`${path}/${status.capture_id}/stop`, { method: 'POST' })
        .then(() => setStatus({ ...status, running: false, capture_id: null }))
        .catch(() => setError('Could not stop the existing capture. Check the connection and retry.'))
    }}>Stop existing capture</button>}
    <label className="flex gap-2"><input type="checkbox" disabled={phase !== 'off'} checked={confirmed} onChange={event => {
      setConfirmed(event.target.checked)
      setArmed(event.target.checked && status?.session_running === false && autoStart)
      if (userId) write(confirmationKey(userId, sessionId), event.target.checked ? 'true' : null)
    }} />I confirm participants have been informed, required consent is in place, and this microphone speech may be transcribed and shared automatically with this course.</label>
    <label className="flex gap-2"><input type="checkbox" checked={autoStart} disabled={!userId} onChange={event => {
      setAutoStart(event.target.checked)
      if (userId) write(autoStartKey(userId), event.target.checked ? null : 'false')
      if (!event.target.checked) setArmed(false)
    }} />
      Start transcribing by itself once I have confirmed for this class and it is live
    </label>
    <label className="flex gap-2"><input type="checkbox" checked={background} onChange={event => setBackground(event.target.checked)} />
      Keep transcribing when this page is in the background
    </label>
    {phase === 'off' ? <button type="button" className={buttonStyles()} disabled={!confirmed || !status?.configured || !status.session_running || status.running} onClick={() => void start()}>Start live transcription</button>
      : <button type="button" className={buttonStyles({ intent: 'danger' })} onClick={() => stop()}>Stop live transcription</button>}
    <p role="status">{phase === 'recording' ? `Microphone live — processing 10-second chunks (${status?.language}).` : phase === 'starting' ? 'Requesting microphone access…' : armed ? 'Ready to start when the class goes live.' : 'Microphone transcription off.'} {last && `Last chunk processed: ${last}.`}</p>
    <p className="text-xs text-muted-foreground">Closing this page stops capture. To keep transcribing when the Teams panel is closed, open this class in the C.L.I.P web app and start transcription there. Pausing or ending the class stops capture.</p>
  </section>
}
