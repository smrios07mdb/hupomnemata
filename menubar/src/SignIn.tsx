/*
 * Menu bar sign-in (Hupomnemata P6, D6): the server's URL and a pasted API
 * token. The token is checked with `GET /api/v1/me`; a read-only one is
 * refused. On success `onSignedIn` stores it (Keychain) and the popover
 * flips to Today. Nothing is stored for a refused token.
 */
import { useState, type FormEvent } from 'react'

import {
  ApiError,
  canWrite,
  createClient,
  DEFAULT_SERVER,
  normalizeServer,
  type Fetch,
  type Me,
} from './ot/client'

export const READ_ONLY_MESSAGE = 'This token is read-only'
export const REJECTED_MESSAGE = 'Token not accepted'
export const UNREACHABLE_MESSAGE = 'Could not reach the server — retry'
export const BAD_URL_MESSAGE = 'This server is not allowed'
export const EXPIRED_MESSAGE = 'Token no longer valid'

export default function SignIn({
  initialServer,
  notice,
  onSignedIn,
  fetchImpl,
}: {
  initialServer: string | null
  /** Shown above the form, e.g. `Token no longer valid`. */
  notice: string | null
  onSignedIn: (server: string, token: string, me: Me) => Promise<void>
  fetchImpl?: Fetch
}) {
  const [server, setServer] = useState(initialServer ?? DEFAULT_SERVER)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const base = normalizeServer(server)
    const secret = token.trim()
    if (!base) {
      setError(BAD_URL_MESSAGE)
      return
    }
    if (!secret) return
    setBusy(true)
    setError(null)
    try {
      const me = await createClient(base, secret, fetchImpl).get<Me>('/api/v1/me')
      if (!canWrite(me)) {
        setError(READ_ONLY_MESSAGE)
        return
      }
      await onSignedIn(base, secret, me)
      setToken('')
    } catch (err) {
      setError(
        err instanceof ApiError && err.status < 500 ? REJECTED_MESSAGE : UNREACHABLE_MESSAGE,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="mb-sec mb-form" onSubmit={submit} noValidate>
      <h1 className="mb-h">Sign in</h1>
      {notice ? (
        <p className="mb-error" role="alert">
          {notice}
        </p>
      ) : null}
      <label className="mb-label" htmlFor="mb-server">
        Server
      </label>
      <input
        id="mb-server"
        className="mb-input"
        type="url"
        autoComplete="url"
        spellCheck={false}
        value={server}
        onChange={(e) => setServer(e.target.value)}
      />
      <label className="mb-label" htmlFor="mb-token">
        API token
      </label>
      <input
        id="mb-token"
        className="mb-input"
        type="password"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        value={token}
        onChange={(e) => setToken(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'mb-token-error' : undefined}
      />
      {error ? (
        <p id="mb-token-error" role="alert" className="mb-error">
          {error}
        </p>
      ) : null}
      <button type="submit" className="mb-btn" disabled={!token.trim() || busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}
