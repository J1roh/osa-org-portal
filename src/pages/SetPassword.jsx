import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, useApi } from '../lib.js'
import { Logo, Button, Field, PasswordInput, ErrorText, Loading, useAction, usePageTitle } from '../ui.jsx'
import { PASSWORD_RULE, passwordProblem } from '../../shared/password.js'

// Opened from a one-time setup or reset link
export default function SetPassword() {
  const { token } = useParams()
  const { data, loading, error: bad } = useApi(`/password-link/${token}`)
  usePageTitle('Set your password')
  const [f, setF] = useState({ password: '', confirm: '' }), [done, setDone] = useState(false)
  const { busy, error, setError, run } = useAction()
  const save = (e) => {
    e.preventDefault()
    const problem = passwordProblem(f.password, data.username)
    if (problem) return setError(problem)
    if (f.password !== f.confirm) return setError('The passwords do not match')
    run(async () => { await api(`/password-link/${token}`, { method: 'POST', body: { password: f.password } }); setDone(true) })
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-sm space-y-4">
        <Link to="/" className="mb-8 block"><Logo /></Link>
        {loading ? <Loading /> : bad ? (
          <><h1 className="text-2xl font-bold text-navy">Link not valid</h1><ErrorText>{bad}</ErrorText>
            <p className="text-sm text-muted">Ask the person who created your account for a new link. <Link to="/help/accounts/setup-link" className="font-semibold text-navy underline">How accounts work</Link></p></>
        ) : done ? (
          <><h1 className="text-2xl font-bold text-navy">Password set</h1><p className="text-sm text-muted">You can now sign in as <b className="text-text">{data.username}</b>.</p>
            <Link to="/signin"><Button kind="gold" className="w-full">Go to sign in</Button></Link></>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div><h1 className="text-2xl font-bold text-navy">{data.purpose === 'reset' ? 'Reset your password' : 'Set your password'}</h1>
              <p className="mt-1 text-sm text-muted">Account: <b className="text-text">{data.username}</b>. This link works once.</p></div>
            <Field label="New password" hint={PASSWORD_RULE}><PasswordInput autoFocus autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></Field>
            <Field label="Confirm new password"><PasswordInput autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required /></Field>
            <ErrorText>{error}</ErrorText>
            <Button kind="gold" busy={busy} className="w-full">Save password</Button>
          </form>
        )}
      </div>
    </main>
  )
}
