// Fork (hupo-note-writes): a line an assistant adds to a project note and what a person types
// in it both stay, on devices that exchange ops through an in-memory server.
import { beforeEach, describe, expect, it } from 'vitest'
import { db, useDatabase } from '../db'
import { applyOps, foldNote, getDeviceId, mutate, planProject, mutateMany, resetDeviceId } from '../ops'
import { activeBody, decodeDoc, encodeDoc, newDoc, toModel, updateBody, type RNode } from '../richtext'
import type { Op, Project } from '../types'
import { foldStrayAppends } from './strayAppends'

type LogOp = Op & { seq: number }
let log: LogOp[] = []
let run = 0

interface Device { name: string; cursor: number }
const device = (name: string): Device => ({ name: `project-appends-${name}-${run}`, cursor: 0 })

async function on<T>(dev: Device, fn: () => Promise<T>): Promise<T> {
  useDatabase(dev.name)
  resetDeviceId()
  await getDeviceId()
  return fn()
}

const push = (op: Op) => { if (!log.some((o) => o.id === op.id)) log.push({ ...op, seq: log.length + 1 }) }

/** What `update_project` writes for append_description. */
const added = (id: string, aid: string, value: string): Op =>
  ({ id: crypto.randomUUID(), entity: 'project', entityId: id, field: `appends.${aid}`, value, ts: Date.now() + 1000, device: 'agent:t1' })

async function sync(dev: Device): Promise<number> {
  return on(dev, async () => {
    const me = await getDeviceId()
    const out = await db.outbox.orderBy('local').toArray()
    for (const { local: _l, ...op } of out) push(op)
    await db.outbox.bulkDelete(out.map((o) => o.local as number))
    await applyOps(log.filter((o) => o.seq > dev.cursor && o.device !== me))
    dev.cursor = log.length
    return out.length
  })
}

async function settle(...list: Device[]): Promise<void> {
  for (let round = 0; round < 10; round++) {
    let sent = 0
    for (const d of list) sent += await sync(d)
    if (sent === 0) return
  }
  throw new Error('devices did not settle')
}

const para = (text: string): RNode => ({ type: 'paragraph', attrs: {}, runs: [{ text, marks: {} }] })
const read = (dev: Device, id: string) => on(dev, async () => (await db.projects.get(id)) as Project)

async function type(dev: Device, id: string, text: string): Promise<void> {
  await on(dev, async () => {
    const p = (await db.projects.get(id)) as Project
    const doc = decodeDoc(p.notes_doc ?? '') ?? newDoc()
    const body = activeBody(doc)
    doc.transact(() => updateBody(body, [...(p.notes_doc ? toModel(body) : []), para(text)]))
    await mutate('project', id, { notes_doc: encodeDoc(doc) })
  })
}

async function project(dev: Device): Promise<string> {
  return on(dev, async () => {
    const { id, change } = await planProject({ name: 'Fence' })
    await mutateMany([change])
    return id
  })
}

const once = (text: string, part: string) => text.split(part).length === 2

beforeEach(() => {
  run++
  log = []
})

describe('a line added to a project note', () => {
  it.each(['typed first', 'added first', 'phone offline'])('keeps both texts: %s', async (order) => {
    const phone = device('phone')
    const laptop = device('laptop')
    const id = await project(laptop)
    await type(laptop, id, 'Plan.')
    await settle(laptop, phone)
    if (order === 'added first') {
      push(added(id, 'x1', 'added line'))
      await sync(phone)
      await type(phone, id, 'Typed.')
    } else {
      await type(phone, id, 'Typed.')
      if (order === 'typed first') await sync(phone)
      push(added(id, 'x1', 'added line'))
      // The laptop merges the line while the phone's text has not arrived.
      if (order === 'phone offline') await sync(laptop)
    }
    await settle(laptop, phone)
    for (const d of [laptop, phone]) {
      const p = await read(d, id)
      for (const part of ['Plan.', 'Typed.', 'added line']) expect(once(p.description ?? '', part), `${d.name}: ${part} in ${p.description}`).toBe(true)
      expect(p.appends?.x1).toBe('')
    }
    expect((await read(laptop, id)).description).toBe((await read(phone, id)).description)
  })

  it('confirmed on this device goes straight into the note', async () => {
    const phone = device('phone')
    const id = await project(phone)
    await type(phone, id, 'Plan.')
    await on(phone, () => mutate('project', id, { 'appends.mine': 'added line' }))
    expect((await read(phone, id)).description).toBe('Plan.\n\nadded line')
    expect(await on(phone, () => db.outbox.filter((o) => o.field.startsWith('appends.')).count())).toBe(0)
  })
})

describe('a rewrite of a project note with a waiting line', () => {
  // The server empties the lines the rewrite had read (internal/sync/hupo_covered_appends.go).
  it.each(['closed', 'had merged the line'])('shows the rewrite alone on a phone that %s', async (phoneWas) => {
    const phone = device('phone')
    const laptop = device('laptop')
    const id = await project(laptop)
    await type(laptop, id, 'Plan.')
    await settle(laptop, phone)
    push(added(id, 'x1', 'added line'))
    if (phoneWas !== 'closed') await sync(phone)
    const ts = Date.now() + 5000
    for (const [field, value] of [['description', 'Plan, added line'], ['appends.x1', '']]) {
      push({ id: crypto.randomUUID(), entity: 'project', entityId: id, field, value, ts, device: 'agent:t1' })
    }
    await settle(laptop, phone)
    await on(phone, () => foldNote('project', id))
    await settle(laptop, phone)
    for (const d of [laptop, phone]) expect((await read(d, id)).description, d.name).toBe('Plan, added line')
  })
})

describe('an older app', () => {
  /** Stores what an app from before this change keeps of the op: a plain key of the row, its cursor past it. */
  async function oldAppReceives(dev: Device, op: Op): Promise<void> {
    push(op)
    dev.cursor = log.length
    await on(dev, async () => {
      const p = (await db.projects.get(op.entityId)) as Project
      await db.projects.put({ ...p, [op.field]: op.value, _clock: { ...p._clock, [op.field]: { ts: op.ts, device: op.device } } } as Project)
    })
  }

  it('merges the line it received once it is updated', async () => {
    const phone = device('phone')
    const id = await project(phone)
    await type(phone, id, 'Plan.')
    await settle(phone)
    await oldAppReceives(phone, added(id, 'x1', 'added line'))
    // It goes on typing and syncing, still old: its note is the pair it knows.
    await on(phone, foldStrayAppends)
    await settle(phone)
    const p = await read(phone, id)
    expect(p.description).toBe('Plan.\n\nadded line')
    expect(Object.keys(p).filter((k) => k.startsWith('appends.'))).toEqual([])
    expect(log.some((o) => o.field === 'appends.x1' && o.value === '')).toBe(true)
  })

  it('does not add a line again that another device merged meanwhile', async () => {
    const phone = device('phone')
    const laptop = device('laptop')
    const id = await project(laptop)
    await type(laptop, id, 'Plan.')
    await settle(laptop, phone)
    await oldAppReceives(phone, added(id, 'x1', 'added line'))
    await sync(laptop)
    await on(phone, foldStrayAppends)
    await settle(laptop, phone)
    for (const d of [laptop, phone]) expect((await read(d, id)).description, d.name).toBe('Plan.\n\nadded line')
  })

  it('fills an empty note with the line', async () => {
    const phone = device('phone')
    const id = await project(phone)
    await settle(phone)
    await oldAppReceives(phone, added(id, 'x1', 'added line'))
    await on(phone, foldStrayAppends)
    expect((await read(phone, id)).description).toBe('added line')
    expect(await on(phone, () => foldNote('project', id))).toBe(false)
  })
})
