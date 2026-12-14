import { Component, useEffect, useState, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import './index.css'
import { api, Auth } from './lib.js'
import { Loading, AskHost } from './ui.jsx'
import Landing from './pages/Landing.jsx'
import { MOVED } from './help/articles.js'
import OrgProfile from './pages/OrgProfile.jsx'
import EventPage from './pages/EventPage.jsx'
import { EventsPage, OrgsPage } from './pages/Directory.jsx'
import Feed from './pages/Feed.jsx'
import SignIn from './pages/SignIn.jsx'
import Help from './pages/Help.jsx'
import NotFound from './pages/NotFound.jsx'
import SetPassword from './pages/SetPassword.jsx'
import OrgPortal from './pages/OrgPortal.jsx'
import AdminPortal from './pages/AdminPortal.jsx'

// Signed in, the home page is the feed (as on LinkedIn, Facebook, X and GitHub). Links to a home section (/#events) still open it.
function Home({ user }) {
  const { hash } = useLocation()
  return user && !hash ? <Navigate to="/feed" replace /> : <Landing />
}
// After sign-in, go back to the page that asked for it (?next=), else the feed. Same-site paths only.
const nextPath = (search) => {
  const n = new URLSearchParams(search).get('next')
  return n && /^\/(?![\/\\])/.test(n) ? n : '/feed'
}
// A ?next= inside the other portal (e.g. /org after signing in as staff) would only show a 403, so use the feed instead.
function SignInRoute({ user }) {
  const { search } = useLocation()
  if (!user) return <SignIn />
  const n = nextPath(search), wrong = (n.startsWith('/org') && user.kind !== 'member') || (n.startsWith('/admin') && user.kind !== 'admin')
  return <Navigate to={wrong ? '/feed' : n} replace />
}
function ToSignIn() {
  const { pathname, search } = useLocation()
  return <Navigate to={`/signin?next=${encodeURIComponent(pathname + search)}`} replace />
}

// Shown instead of a blank page when the server or database is down, or a page crashes
const Problem = ({ title, text }) => (
  <main className="grid min-h-dvh place-items-center bg-canvas p-6 text-center">
    <div className="max-w-md">
      <h1 className="text-2xl font-semibold text-text">{title}</h1>
      <p className="mt-2 text-muted">{text}</p>
      <button type="button" onClick={() => location.reload()} className="mt-6 rounded-lg bg-navy px-5 py-2.5 font-medium text-white">Reload</button>
    </div>
  </main>
)
class Boundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  // a page usually crashes because its data did not load: if the database is down, say that instead
  componentDidCatch() { api('/public').catch((e) => e.down && this.setState({ down: e.message })) }
  render() {
    const { error, down } = this.state
    if (down) return <Problem title="The portal is offline" text={down} />
    return error ? <Problem title="This page could not load" text="Something went wrong. Reload to try again. If it keeps happening, check that the portal server and MySQL are running." /> : this.props.children
  }
}

function App() {
  const [user, setUser] = useState(undefined)
  const [down, setDown] = useState(null)
  const refresh = () => api('/me').then((r) => setUser(r.user), (e) => (e.down || !e.status || e.status >= 500 ? setDown(e.down ? e.message : 'The portal server is not responding. Start it with run.bat, then reload.') : setUser(null)))
  useEffect(() => { refresh() }, [])
  if (down) return <Problem title="The portal is offline" text={down} />
  const can = (p) => !!user && (user.is_system || user.perms.includes(p))
  if (user === undefined) return <Loading />
  const gate = (kind, el) => (user?.kind === kind ? el : user ? <NotFound code={403} /> : <ToSignIn />)
  return (
    <Auth.Provider value={{ user, refresh, can }}>
      <Routes>
        <Route path="/" element={<Home user={user} />} />
        <Route path="/announcements" element={<Navigate to="/feed?org=osa" replace />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/orgs" element={<OrgsPage />} />
        <Route path="/orgs/:id" element={<OrgProfile />} />
        <Route path="/events/:id" element={<EventPage />} />
        <Route path="/feed" element={<Feed />} />
        {Object.entries(MOVED).map(([from, to]) => <Route key={from} path={from} element={<Navigate to={to} replace />} />)}
        <Route path="/help" element={<Help />} />
        <Route path="/help/:section" element={<Help />} />
        <Route path="/help/:section/:article" element={<Help />} />
        <Route path="/set-password/:token" element={<SetPassword />} />
        <Route path="/signin" element={<SignInRoute user={user} />} />
        <Route path="/org/*" element={gate('member', <OrgPortal />)} />
        <Route path="/admin/*" element={gate('admin', <AdminPortal />)} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Auth.Provider>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter><Boundary><App /></Boundary><AskHost /></BrowserRouter></StrictMode>,
)
