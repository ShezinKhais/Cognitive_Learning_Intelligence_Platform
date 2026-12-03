import CourseRostersPage from '../../src/pages/CourseRostersPage'
import SessionReportPage from '../../src/pages/SessionReportPage'
import { ToastProvider } from '../../src/components/ui/toast'
import LecturerMeetingPanel from '../../src/features/live/LecturerMeetingPanel'
import StudentMyDataPage from '../../src/pages/StudentMyDataPage'
import { BrowserRouter, Link, MemoryRouter, Route, Routes } from 'react-router'
import DiscussionPanel from '../../src/features/discussion/DiscussionPanel'
import { useState } from 'react'
import StudentLiveSessionPage, { LiveSessionPanel } from '../../src/pages/StudentLiveSessionPage'
import { TeamsProvider } from '../../src/teams/TeamsProvider'
import { createRoot } from 'react-dom/client'
import { AttentionControls } from '../../src/features/attention/AttentionControls'
import { SocraticChatPanel } from '../../src/features/chat/SocraticChatPanel'
import { useLiveSession as useStudentSession } from '../../src/features/student/useLiveSession'
import { useLiveSession as useLecturerSession } from '../../src/features/live/useLiveSession'
import { useMaterialProgress } from '../../src/features/materials/useMaterialProgress'
import { BreakoutRoomSelection } from '../../src/features/student/BreakoutRoomSelection'
import '../../src/index.css'
import { saveAccessToken, getAccessToken, clearAccessToken } from '../../src/api'

// Test entry only: exercise the same memory-only credentials as production.
Object.assign(window, { testAuth: { saveAccessToken, getAccessToken, clearAccessToken } })
saveAccessToken('test-only')

export function Harness() {
  const [enabled, setEnabled] = useState(true)
  const [mounted, setMounted] = useState(true)
  const [rejected, setRejected] = useState(0)
  return <main>
    <button onClick={() => setEnabled(!enabled)}>Toggle session connection</button>
    <button onClick={() => setMounted(!mounted)}>Toggle sensor mount</button>
    <button onClick={() => setRejected(rejected + 1)}>Reject consent</button>
    {mounted && <AttentionControls enabled={enabled} consentRejected={rejected} onSignal={value => {
      window.dispatchEvent(new CustomEvent('test-summary', { detail: value }))
      return true
    }} />}
    <SocraticChatPanel sessionId="phase8" />
  </main>
}
function StudentSocket() {
  const { state, confirmRoom } = useStudentSession('refresh-session', 'active')
  return <main>Student socket: {state.connection}
    <BreakoutRoomSelection onSelect={confirmRoom} serverError={state.error}
      enabled={state.connection === 'connected' && state.sessionStatus === 'active' && !state.paused} />
  </main>
}
function LecturerSocket() {
  const { connectionStatus } = useLecturerSession('refresh-session')
  return <main>Lecturer socket: {connectionStatus}</main>
}
function ProgressSocket() {
  const status = useMaterialProgress(() => {})
  return <main>Progress socket: {status}</main>
}
const socket = new URLSearchParams(window.location.search).get('socket')
const root = createRoot(document.getElementById('root')!)
// Lets a test leave the page in place, as in-app navigation does.
Object.assign(window, { unmountHarness: () => root.unmount() })
root.render(
  socket === 'student-entry' ? <MemoryRouter initialEntries={['/student/session/new-session/live']}><TeamsProvider>
    <Link to="/student/session/other-session/live">Open another class</Link>
    <Routes><Route path="/student/session/:sessionId/live" element={<StudentLiveSessionPage />} /></Routes>
  </TeamsProvider></MemoryRouter> :
  socket === 'student-panel' ? <MemoryRouter><TeamsProvider><LiveSessionPanel session={{
    id: 'completion-session', course_code: 'SYNTHETIC', title: 'Student completion regression',
    lecturer_id: 'lecturer', status: 'active',
  }} compact={new URLSearchParams(window.location.search).get('compact') === '1'}
    clip={new URLSearchParams(window.location.search).get('frame') === 'sidePanel'}
    dialog={new URLSearchParams(window.location.search).get('frame') === 'dialog'} /></TeamsProvider></MemoryRouter> :
  socket === 'lecturer-panel' ? <MemoryRouter><TeamsProvider>
    <LecturerMeetingPanel sessionId="new-session" />
  </TeamsProvider></MemoryRouter> :
  socket === 'course-rosters' ? <MemoryRouter><ToastProvider><CourseRostersPage /></ToastProvider></MemoryRouter> :
  socket === 'session-results' ? <MemoryRouter initialEntries={['/lecturer/sessions/report-fixture']}><Routes>
    <Route path="/lecturer/sessions/:sessionId" element={<SessionReportPage />} />
  </Routes></MemoryRouter> :
  socket === 'mydata' ? <BrowserRouter><StudentMyDataPage /></BrowserRouter> :
  socket === 'discussion' ? <DiscussionPanel sessionId="discussion-session" chatEnabled publisher={new URLSearchParams(window.location.search).has('publisher')} /> :
  socket === 'student' ? <StudentSocket /> :
  socket === 'lecturer' ? <LecturerSocket /> :
  socket === 'progress' ? <ProgressSocket /> : <Harness />,
)
