/*
 * The menu bar's OpenTodo REST client (Hupomnemata P6, D4).
 *
 * Every call sends `Authorization: Bearer <token>` and JSON; every create
 * sends an `Idempotency-Key`. An error answers `{error: {code, message}}`
 * and is thrown as an `ApiError`. A 401 is also announced once through
 * `onUnauthorized`, so the popover can go back to sign-in wherever the
 * request came from. A request that never reached the server throws a
 * `NetworkError`.
 */

import { apiFetch } from './http'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** The input the server refused (`error.field` of a 400 `invalid_input`). */
  readonly field?: string
  constructor(status: number, code: string, message: string, field?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    if (field) this.field = field
  }
}

export class NetworkError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause))
    this.name = 'NetworkError'
  }
}

const unauthorized = new Set<() => void>()

/** Called on any 401. Returns the unsubscribe. */
export function onUnauthorized(fn: () => void): () => void {
  unauthorized.add(fn)
  return () => {
    unauthorized.delete(fn)
  }
}

export const DEFAULT_SERVER = 'https://hupomnemata.fly.dev'

/** The https host the menu bar may reach; any other https server is refused. */
const SERVER_HOST = 'hupomnemata.fly.dev'

/**
 * A server URL the menu bar may talk to — exactly the HTTP plugin's
 * allowlist (D10): `https://hupomnemata.fly.dev`, or `http://` on this Mac
 * (127.0.0.1 or localhost, any port). Answers the URL without a trailing
 * slash, or null.
 */
export function normalizeServer(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.username || url.password || url.search || url.hash) return null
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  const fly = url.protocol === 'https:' && url.host === SERVER_HOST
  if (!fly && !(url.protocol === 'http:' && local)) return null
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`
}

export type Fetch = typeof fetch

export type Client = {
  readonly server: string
  get<T>(path: string): Promise<T>
  /** A create: `key` is the Idempotency-Key. */
  create<T>(path: string, body: unknown, key: string): Promise<T>
  patch<T>(path: string, body: unknown): Promise<T>
  /** A read that sends a body (`quick-add/parse`). */
  post<T>(path: string, body: unknown): Promise<T>
  /** A delete; a 204 answers null. */
  del<T = null>(path: string): Promise<T>
}

/** Idempotency-Key: 1 to 128 of letters, digits and `. _ : -` (docs/api.md). */
export function validKey(key: string): boolean {
  return /^[A-Za-z0-9._:-]{1,128}$/.test(key)
}

export function createClient(
  server: string,
  token: string,
  fetchImpl: Fetch = apiFetch,
): Client {
  // Outside the allowlist nothing is sent, whatever the stored URL says.
  const allowed = normalizeServer(server) === server
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    key?: string,
  ): Promise<T> {
    if (!allowed) throw new Error('server not allowed')
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (key !== undefined) {
      if (!validKey(key)) throw new Error(`bad Idempotency-Key ${key}`)
      headers['Idempotency-Key'] = key
    }
    let res: Response
    try {
      res = await fetchImpl(`${server}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        // No cookies: the token is the only credential (D10).
        credentials: 'omit',
      })
    } catch (e) {
      throw new NetworkError(e)
    }
    const text = await res.text()
    let data: unknown = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = null
      }
    }
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string; field?: string } } | null)
        ?.error
      if (res.status === 401) unauthorized.forEach((fn) => fn())
      throw new ApiError(
        res.status,
        err?.code ?? `http_${res.status}`,
        err?.message ?? res.statusText ?? `HTTP ${res.status}`,
        err?.field,
      )
    }
    return data as T
  }

  return {
    server,
    get: (path) => request('GET', path),
    create: (path, body, key) => request('POST', path, body, key),
    patch: (path, body) => request('PATCH', path, body),
    post: (path, body) => request('POST', path, body),
    del: (path) => request('DELETE', path),
  }
}

/** What `GET /api/v1/me` answers that the menu bar reads. */
export type Me = {
  user: { id: string; email?: string; name?: string }
  auth?: { method?: string; scope?: string }
  keep_open_subtasks?: boolean
}

/** Scopes that may write tasks; `app` acts as `full` (docs/api.md). */
export function canWrite(me: Me): boolean {
  const scope = me.auth?.scope
  return scope === 'full' || scope === 'app' || scope === 'admin'
}
