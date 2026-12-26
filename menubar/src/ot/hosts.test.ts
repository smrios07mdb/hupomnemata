import { beforeEach, describe, expect, it } from 'vitest'

import { createClient } from './client'
import { fakeOpenTodo } from './fakeOpenTodo'
import { createHosts, HOSTS_KEY } from './hosts'

const T0 = 1_800_000_000_000

function setup() {
  const fake = fakeOpenTodo({ now: () => T0 })
  const client = createClient('https://hupomnemata.fly.dev', 'tok', fake.fetchImpl)
  const hosts = createHosts({ client, today: () => '2027-01-15', now: () => T0 })
  return { fake, hosts }
}

const stored = () => JSON.parse(localStorage.getItem(HOSTS_KEY) ?? '{}')

describe('host tasks (Hupomnemata P7)', () => {
  beforeEach(() => localStorage.clear())

  it('finds each host by exact title among open tasks', async () => {
    const { fake, hosts } = setup()
    fake.addTask({ title: 'Focus (no task) ' })
    fake.addTask({ title: 'Focus (no task)', completed_at: 1 })
    const focus = fake.addTask({ title: 'Focus (no task)' })
    fake.addTask({ title: 'Breathe' }) // not a habit
    fake.addTask({ title: 'Breathe', habit: true, habit_graduated_at: 5 })
    const breathe = fake.addTask({ title: 'Breathe', habit: true, recurrence: 'every day' })
    expect(await hosts.get('focus')).toBe(focus.id)
    expect(await hosts.get('breathe')).toBe(breathe.id)
    expect(stored()).toEqual({ focus: focus.id, breathe: breathe.id })
    expect(fake.calls.filter((c) => c.method === 'POST')).toEqual([])
  })

  it('a Breathe paused with no end is still the host, with or without a stored id', async () => {
    const { fake, hosts } = setup()
    const paused = fake.addTask({ title: 'Breathe', habit: true, habit_paused: '2027-01-10..', habit_graduated_at: 5 })
    expect(await hosts.get('breathe')).toBe(paused.id)
    expect(await hosts.get('breathe')).toBe(paused.id)
    expect(fake.calls.filter((c) => c.method === 'POST')).toEqual([])
  })

  it('a graduated Breathe is not the host, whatever an old pause left behind', async () => {
    const { fake, hosts } = setup()
    const done = fake.addTask({ title: 'Breathe', habit: true, habit_paused: '2027-01-01..2027-01-05 7', habit_graduated_at: 5 })
    expect(await hosts.get('breathe')).not.toBe(done.id)
  })

  it('creates them with their keys; "Focus (no task)" is Someday', async () => {
    const { fake, hosts } = setup()
    const focus = await hosts.get('focus')
    const breathe = await hosts.get('breathe')
    const posts = fake.calls.filter((c) => c.method === 'POST')
    expect(posts.map((c) => [c.headers['Idempotency-Key'], c.body])).toEqual([
      ['hupo-host-focus', { title: 'Focus (no task)', start: 'someday' }],
      ['hupo-host-breathe', { title: 'Breathe', recurrence: 'every day', due: { date: '2027-01-15' }, habit: true }],
    ])
    // Out of Today and the Inbox: no project, no due, but a start.
    const f = fake.tasks.get(focus)!
    expect([f.project_id ?? null, f.due ?? null, f.start]).toEqual([null, null, 'someday'])
    expect(fake.tasks.get(breathe)!.habit).toBe(true)
  })

  it('a stored id is checked on use; a 404 rediscovers', async () => {
    const { fake, hosts } = setup()
    const first = await hosts.get('focus')
    expect(await hosts.get('focus')).toBe(first)
    fake.tasks.delete(first)
    const other = fake.addTask({ title: 'Focus (no task)' })
    expect(await hosts.get('focus')).toBe(other.id)
    expect(stored().focus).toBe(other.id)
  })

  it('a keyed create that replays a tombstone creates again with <key>-<ms>', async () => {
    const { fake, hosts } = setup()
    const first = await hosts.get('focus')
    fake.tasks.get(first)!.deleted_at = T0
    const next = await hosts.get('focus')
    expect(next).not.toBe(first)
    const keys = fake.calls.filter((c) => c.method === 'POST').map((c) => c.headers['Idempotency-Key'])
    expect(keys).toEqual(['hupo-host-focus', 'hupo-host-focus', `hupo-host-focus-${T0}`])
    expect(stored().focus).toBe(next)
  })

  it('a key whose first create differs (409) creates again with <key>-<ms>', async () => {
    const { fake, hosts } = setup()
    const first = await hosts.get('breathe')
    // Deleted by the user; another day's body under the same key is a 409.
    fake.tasks.get(first)!.deleted_at = T0
    const h2 = createHosts({
      client: createClient('https://hupomnemata.fly.dev', 'tok', fake.fetchImpl),
      today: () => '2027-01-16',
      now: () => T0,
    })
    const next = await h2.get('breathe')
    expect(next).not.toBe(first)
    expect(fake.calls.at(-1)!.headers['Idempotency-Key']).toBe(`hupo-host-breathe-${T0}`)
  })

  it('two callers at once share one lookup', async () => {
    const { fake, hosts } = setup()
    const [a, b] = await Promise.all([hosts.get('focus'), hosts.get('focus')])
    expect(a).toBe(b)
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  })
})
