import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError, canWrite, createClient, normalizeServer, onUnauthorized } from './client'
import { fakeServer } from './fakeServer'

const S = 'https://hupomnemata.fly.dev'

describe('createClient (Hupomnemata P6)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('sends the bearer token and JSON on every call, and the key on a create', async () => {
    const { calls, fetchImpl } = fakeServer(() => ({ status: 201, body: { id: 'x' } }))
    const c = createClient(S, 'tok', fetchImpl)
    await c.get('/api/v1/me')
    await c.create('/api/v1/tasks', { title: 'a' }, 'hupo-sp-1')
    await c.patch('/api/v1/tasks/x', { completed_at: null })
    await c.post('/api/v1/quick-add/parse', { line: 'a' })
    for (const call of calls) {
      expect(call.headers.Authorization).toBe('Bearer tok')
      expect(call.headers.Accept).toBe('application/json')
    }
    expect(calls[0].headers['Content-Type']).toBeUndefined()
    expect(calls.slice(1).every((c) => c.headers['Content-Type'] === 'application/json')).toBe(true)
    expect(calls[1].headers['Idempotency-Key']).toBe('hupo-sp-1')
    expect(calls.filter((c) => c.headers['Idempotency-Key']).length).toBe(1)
  })

  it('refuses a key the server would refuse, before sending', async () => {
    const { calls, fetchImpl } = fakeServer(() => ({ body: {} }))
    await expect(createClient(S, 't', fetchImpl).create('/x', {}, 'bad key')).rejects.toThrow()
    expect(calls).toHaveLength(0)
  })

  it('a 401 tells every listener, and throws the API error', async () => {
    const { fetchImpl } = fakeServer(() => ({
      status: 401,
      body: { error: { code: 'unauthorized', message: 'bad token' } },
    }))
    const heard = vi.fn()
    const off = onUnauthorized(heard)
    const err = (await createClient(S, 't', fetchImpl).get('/api/v1/me').catch((e: unknown) => e)) as ApiError
    off()
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(401)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('a read token cannot write', () => {
    expect(canWrite({ user: { id: 'u' }, auth: { scope: 'read' } } as never)).toBe(false)
    expect(canWrite({ user: { id: 'u' }, auth: { scope: 'full' } } as never)).toBe(true)
  })

  it('takes exactly the HTTP plugin allowlist: fly.dev, or http on this Mac', () => {
    expect(normalizeServer('https://hupomnemata.fly.dev/')).toBe('https://hupomnemata.fly.dev')
    expect(normalizeServer('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080')
    expect(normalizeServer('http://localhost:8080/')).toBe('http://localhost:8080')
    expect(normalizeServer('https://example.com')).toBeNull()
    expect(normalizeServer('https://hupomnemata.fly.dev.example.com')).toBeNull()
    expect(normalizeServer('https://hupomnemata.fly.dev:8443')).toBeNull()
    expect(normalizeServer('http://hupomnemata.fly.dev')).toBeNull()
    expect(normalizeServer('http://192.168.1.2:8080')).toBeNull()
    expect(normalizeServer('http://example.com')).toBeNull()
    expect(normalizeServer('https://u:p@example.com')).toBeNull()
    expect(normalizeServer('ftp://example.com')).toBeNull()
    expect(normalizeServer('nonsense')).toBeNull()
  })

  it('refuses a server outside the allowlist before any request', async () => {
    const { calls, fetchImpl } = fakeServer(() => ({ body: {} }))
    for (const bad of ['https://example.com', 'https://hupomnemata.fly.dev.example.com', 'http://192.168.1.2:8080']) {
      const c = createClient(bad, 't', fetchImpl)
      await expect(c.get('/api/v1/me')).rejects.toThrow('server not allowed')
      await expect(c.create('/api/v1/tasks', { title: 'a' }, 'k')).rejects.toThrow('server not allowed')
    }
    expect(calls).toHaveLength(0)
  })

  it('uses the fetch it is given, never the page fetch, and sends no cookies', async () => {
    const page = vi.spyOn(globalThis, 'fetch')
    const { calls, fetchImpl } = fakeServer(() => ({ body: { ok: true } }))
    await createClient(S, 't', fetchImpl).get('/api/v1/me')
    expect(calls).toHaveLength(1)
    expect(page).not.toHaveBeenCalled()
    const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit
    expect(init.credentials).toBe('omit')
    expect(Object.keys(init.headers as Record<string, string>).map((h) => h.toLowerCase())).not.toContain('origin')
  })
})
