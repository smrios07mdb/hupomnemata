import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, createClient } from './client'
import { fakeServer, type Call } from './fakeServer'
import {
  assignKeys,
  DRAFT_KEY,
  footerCount,
  KEYS_KEY,
  readDraft,
  readEntries,
  sendScratch,
} from './scratch'

const CLOCK = () => ({ today: '2026-12-09', now: '10:00', ms: Date.UTC(2026, 11, 9, 15) })
let n = 0
const uuid = () => `u${++n}`

function parseOf(line: string) {
  if (line.startsWith('call dentist'))
    return {
      title: 'call dentist',
      fields: {
        due: { date: '2026-12-10', time: '15:00' },
        priority: 1,
        estimate_minutes: 30,
        labels: [{ name: 'health' }],
        reminders: [{ kind: 'relative', offset_minutes: 15 }],
        links: ['https://example.com'],
        spent_minutes: 10,
      },
    }
  return { title: line, fields: {} }
}

/** An OpenTodo that keeps tasks by key, as the server's idempotency does. */
function server(opts: { failTitle?: string; failOnce?: boolean } = {}) {
  const byKey = new Map<string, unknown>()
  let failed = false
  return fakeServer((c: Call) => {
    if (c.path === '/api/v1/quick-add/parse') return { body: parseOf((c.body as { line: string }).line) }
    const key = c.headers['Idempotency-Key']
    if (c.path === '/api/v1/tasks' && (c.body as { title: string }).title === opts.failTitle) {
      if (!opts.failOnce || !failed) {
        failed = true
        return { status: 500, body: { error: { code: 'internal', message: 'boom' } } }
      }
    }
    if (key && byKey.has(key)) return { status: 200, body: byKey.get(key) }
    const body = { id: `id-${key}` }
    if (key) byKey.set(key, body)
    return { status: 201, body }
  })
}

beforeEach(() => {
  localStorage.clear()
  n = 0
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('sendScratch (Hupomnemata P6, D5)', () => {
  it('one task per line, each create keyed hupo-sp-<uuid>; the pad empties', async () => {
    const { calls, fetchImpl } = server()
    const client = createClient('https://hupomnemata.fly.dev', 't', fetchImpl)
    const r = await sendScratch('buy milk\n\nread ten pages\n', { client, clock: CLOCK, uuid })
    const creates = calls.filter((c) => c.path === '/api/v1/tasks')
    expect(creates.map((c) => c.body)).toEqual([{ title: 'buy milk' }, { title: 'read ten pages' }])
    expect(creates.map((c) => c.headers['Idempotency-Key'])).toEqual(['hupo-sp-u1', 'hupo-sp-u2'])
    expect(calls.filter((c) => c.path === '/api/v1/quick-add/parse')[0].body).toEqual({
      line: 'buy milk',
      today: '2026-12-09',
      now: '10:00',
    })
    expect(r).toEqual({ leftover: '', sent: 2, result: 'Sent 2 tasks' })
    expect(readDraft()).toBe('')
    expect(localStorage.getItem(KEYS_KEY)).toBeNull()
  })

  it('labels, reminders, links and spent time go to their own keyed calls', async () => {
    const { calls, fetchImpl } = server()
    const client = createClient('https://hupomnemata.fly.dev', 't', fetchImpl)
    await sendScratch('call dentist tomorrow 3pm p1 +30m', { client, clock: CLOCK, uuid })
    const k = 'hupo-sp-u1'
    expect(calls.filter((c) => c.method === 'POST' && c.path !== '/api/v1/quick-add/parse').map((c) => [c.path, c.headers['Idempotency-Key']])).toEqual([
      ['/api/v1/labels', `${k}-l0`],
      ['/api/v1/tasks', k],
      ['/api/v1/reminders', `${k}-r0`],
      [`/api/v1/tasks/id-${k}/attachments`, `${k}-a0`],
      ['/api/v1/time-entries', `${k}-t`],
    ])
    const task = calls.find((c) => c.path === '/api/v1/tasks')!.body
    expect(task).toEqual({
      title: 'call dentist',
      due: { date: '2026-12-10', time: '15:00' },
      priority: 1,
      estimate_minutes: 30,
      labels: [`id-${k}-l0`],
    })
    const te = calls.find((c) => c.path === '/api/v1/time-entries')!.body as Record<string, number>
    expect(te.endedAt - te.startedAt).toBe(10 * 60_000)
  })

  it('a 500 keeps the line and its key; the retry sends the same key, no duplicate', async () => {
    const { calls, fetchImpl } = server({ failTitle: 'buy milk', failOnce: true })
    const client = createClient('https://hupomnemata.fly.dev', 't', fetchImpl)
    const first = await sendScratch('read ten pages\nbuy milk', { client, clock: CLOCK, uuid })
    expect(first.result).toBe('Sent 1 · 1 not sent, still here')
    expect(first.leftover).toBe('buy milk')
    expect(readDraft()).toBe('buy milk')
    expect(readEntries().map((e) => e.key)).toEqual(['hupo-sp-u2'])

    const second = await sendScratch(readDraft(), { client, clock: CLOCK, uuid })
    expect(second.result).toBe('Sent 1 task')
    const milk = calls.filter(
      (c) => c.path === '/api/v1/tasks' && (c.body as { title: string }).title === 'buy milk',
    )
    expect(milk.map((c) => c.headers['Idempotency-Key'])).toEqual(['hupo-sp-u2', 'hupo-sp-u2'])
    // Parsed once: the saved body is what the retry sends.
    expect(calls.filter((c) => (c.body as { line?: string })?.line === 'buy milk')).toHaveLength(1)
  })

  it('a quit between lines keeps the unsent lines and their keys', async () => {
    let creates = 0
    const { fetchImpl } = fakeServer((c) => {
      if (c.path === '/api/v1/quick-add/parse') return { body: parseOf((c.body as { line: string }).line) }
      creates += 1
      // The app quits during the second create: the request never returns.
      if (creates === 2) return new Promise<undefined>(() => {})
      return { status: 201, body: { id: 'x' } }
    })
    const client = createClient('https://hupomnemata.fly.dev', 't', fetchImpl)
    void sendScratch('one\ntwo\nthree', { client, clock: CLOCK, uuid })
    await vi.waitFor(() => expect(creates).toBe(2))
    // What a relaunch reads back:
    expect(localStorage.getItem(DRAFT_KEY)).toBe('two\nthree')
    expect(readEntries().map((e) => [e.line, e.key])).toEqual([
      ['two', 'hupo-sp-u2'],
      ['three', 'hupo-sp-u3'],
    ])
  })

  it('a 401 stops the send and keeps what was not sent', async () => {
    const { fetchImpl } = fakeServer(() => ({ status: 401, body: { error: { code: 'unauthorized', message: 'x' } } }))
    const client = createClient('https://hupomnemata.fly.dev', 't', fetchImpl)
    await expect(sendScratch('a\nb', { client, clock: CLOCK, uuid })).rejects.toBeInstanceOf(ApiError)
    expect(readDraft()).toBe('a\nb')
  })

  it('assignKeys reuses a saved key for the same text, once', () => {
    const saved = [{ line: 'a', key: 'hupo-sp-k1' }]
    expect(assignKeys(['a', 'a', 'b'], saved, uuid).map((e) => e.key)).toEqual([
      'hupo-sp-k1',
      'hupo-sp-u1',
      'hupo-sp-u2',
    ])
  })

  it('footerCount', () => {
    expect(footerCount('')).toBe('Nothing to send')
    expect(footerCount('a\n\nb')).toBe('2 lines → 2 tasks')
    expect(footerCount('a')).toBe('1 line → 1 task')
  })

  it('labels go as label ids in `labels`, not `label_ids` (docs/api.md:706)', async () => {
    const { calls, fetchImpl } = server()
    const client = createClient('https://hupomnemata.fly.dev', 't', fetchImpl)
    await sendScratch('call dentist', { client, clock: CLOCK, uuid })
    const body = calls.find((c) => c.path === '/api/v1/tasks')!.body as Record<string, unknown>
    expect(body.labels).toEqual(['id-hupo-sp-u1-l0'])
    expect(body).not.toHaveProperty('label_ids')
  })
})
