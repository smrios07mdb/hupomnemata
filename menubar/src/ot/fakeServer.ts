/*
 * A stubbed OpenTodo for the menu bar's tests: records every request and
 * answers from handlers. Test-only.
 */
import { vi } from 'vitest'

export type Call = {
  method: string
  path: string
  headers: Record<string, string>
  body: unknown
}

type Answer = { status?: number; body?: unknown } | undefined
type Handler = (call: Call) => Answer | Promise<Answer>

export function fakeServer(handler: Handler) {
  const calls: Call[] = []
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url))
    const call: Call = {
      method: init?.method ?? 'GET',
      path: u.pathname + u.search,
      headers: { ...(init?.headers as Record<string, string>) },
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    const r = (await handler(call)) ?? { status: 404, body: { error: { code: 'not_found', message: 'no' } } }
    const status = r.status ?? 200
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch }
}
