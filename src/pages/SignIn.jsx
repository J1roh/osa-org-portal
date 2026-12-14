import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { api, useAuth } from '../lib.js'
import CampusMap, { MapLines } from '../CampusMap.jsx'
import { Logo, Button, Field, Input, PasswordInput, ErrorText, useAction, usePageTitle } from '../ui.jsx'

export default function SignIn() {
  usePageTitle('Sign in')
  const { refresh } = useAuth()
  const [form, setForm] = useState({ username: '', password: '' })
  const { busy, error, run } = useAction()
  const submit = (e) => {
    e.preventDefault()
    run(async () => { await api('/login', { method: 'POST', body: form }); await refresh() })
  }
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-navy p-10 text-white lg:flex">
        <CampusMap className="absolute inset-0" pin={false} />
        <div className="pointer-events-none absolute inset-0 bg-navy/45" />
        <MapLines />
        {/* progressive blur behind the headline: blurs map and lines, fading out upward */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] backdrop-blur-md [mask-image:linear-gradient(to_top,black_45%,transparent)]" />
        {/* edge fades like the landing hero (the map adds the blur); darker at the bottom behind the headline */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[25%] bg-gradient-to-b from-ink/45 via-ink/15 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[45%] bg-gradient-to-t from-ink via-ink/60 to-transparent" />
        <Link to="/" className="relative w-fit"><Logo light /></Link>
        <div className="pointer-events-none relative">
          <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight">Your central hub for organization accreditation and event approvals.</h1>
          <p className="mt-5 max-w-md text-white/75">Accounts are not open sign-up. Admins and OSA staff are created by an admin. Organization presidents get theirs when OSA registers the organization, and members are added by their organization leader.</p>
        </div>
        <div className="absolute bottom-0 left-0 flex items-center gap-2 bg-canvas py-2 pl-10 pr-12 text-xs font-medium text-navy [clip-path:polygon(0_0,85%_0,100%_100%,0_100%)]">
          <span className="size-2 rounded-full border-2 border-gold" />Office of Student Affairs · USTP
        </div>
      </aside>
      <main className="flex items-center justify-center p-6">
        <motion.form onSubmit={submit} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm space-y-4">
          <Link to="/" className="mb-8 block lg:hidden"><Logo /></Link>
          <div>
            <h2 className="text-2xl font-bold text-navy">Sign in</h2>
            <p className="mt-1 text-sm text-muted">Organization officers and OSA staff use the same sign-in.</p>
          </div>
          <Field label="Username"><Input autoFocus autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /></Field>
          <Field label="Password"><PasswordInput autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></Field>
          <ErrorText>{error}</ErrorText>
          <Button kind="gold" busy={busy} className="w-full">Sign in</Button>
          <p className="text-center text-xs text-muted"><Link to="/help/accounts/get-an-account" className="font-semibold text-navy underline hover:text-gold">How do I get an account?</Link><span className="mx-2">·</span><Link to="/help/policies/privacy" className="hover:text-navy">Privacy</Link></p>
        </motion.form>
      </main>
    </div>
  )
}
