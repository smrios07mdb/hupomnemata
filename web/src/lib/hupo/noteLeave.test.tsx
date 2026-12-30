// @vitest-environment happy-dom
// A note typed right before the page closes (OpenSpec change save-note-on-leave): it is kept
// on the device at once and merged at the next start, with what other devices wrote since.
// The writes and the sync loop are real; only the server is made up.
import 'fake-indexeddb/auto'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NotesEditor, { noteViewOf } from '../../app/NotesEditor'
import { clearDeviceData } from '../../app/signOut'
import { render, waitFor } from '../../ui/test-utils'
import { db, tableOf, useDatabase } from '../db'
import { DocTooLargeError } from '../docfields'
import { uuid } from '../ids'
import * as ops from '../ops'
import { decodeDoc, encodeDoc, foldText, mergeDocs, projectDoc } from '../richtext'
import { startSync, stopSync } from '../sync'
import type { Entity, Op } from '../types'
import { saveKeptNotes, UNSAVED_NOTES_KEY, whileKept } from './noteJournal'

const server = vi.hoisted(() => ({ ops: [] as unknown[] }))
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: {
    sync: async () => ({ applied: 0, ops: server.ops.splice(0), cursor: 5, hasMore: false, serverTime: Date.now() }),
    calendarEvents: async () => ({ events: [], subscriptions: [] }),
    calendarFeedsSwitch: { get: async () => ({ enabled: true }) },
    calendarSyncSwitch: { get: async () => ({ enabled: false }) },
    listNotifications: async () => ({ notifications: [], unread: 0 }),
  },
}))

let n = 0
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('opentodo.user', '{"id":"u1"}')
  useDatabase(`hupo-note-leave-${Date.now()}-${n++}`)
  ops.resetDeviceId()
  server.ops = []
  vi.stubGlobal('EventSource', class { addEventListener() {} removeEventListener() {} close() {} })
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
})
afterEach(() => {
  stopSync()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const kept = () => localStorage.getItem(UNSAVED_NOTES_KEY)
type Row = { notes_doc?: string; description?: string; note_mentions?: string[]; _clock?: Record<string, { ts: number }> }
const row = async (entity: Entity, id: string) => (await tableOf(entity).get(id)) as Row
const text = async (entity: Entity, id: string) => (await row(entity, id)).description
const never = () => new Promise<never>(() => {})
const refuse = (err: Error) => async () => { throw err }

/** A note that says "Tiles", in each place a note is written. */
async function noteOf(entity: Entity): Promise<string> {
  const id = entity === 'task' ? await ops.createTask({ title: 'Kitchen' }) : entity === 'project' ? await ops.createProject({ name: 'Kitchen' }) : uuid()
  await ops.mutate(entity, id, { ...(entity === 'note' ? { title: 'Kitchen', created_at: Date.now() } : {}), notes_doc: foldText('', 'Tiles', 1, 'a') })
  return id
}
/** The document with `words` added at the end of its first line, as the editor writes it. */
function typed(doc: string, words: string): string {
  const d = decodeDoc(doc)!
  const name = [...d.share.keys()].sort().at(-1)!
  const line = d.getXmlFragment(name).get(0) as unknown as { get: (i: number) => { insert: (i: number, s: string) => void; length: number } }
  line.get(0).insert(line.get(0).length, words)
  return encodeDoc(d)
}
/** Types `words` and closes the page before the save's first database read is done. */
async function typedThenClosed(entity: Entity, id: string, words: string) {
  void whileKept(entity, id, { notes_doc: typed((await row(entity, id)).notes_doc!, words) }, never)
}

describe('a note whose save the closing page cut off', () => {
  it.each(['task', 'project', 'note'] as Entity[])('is there on the next start (%s)', async (entity) => {
    const id = await noteOf(entity)
    await typedThenClosed(entity, id, ' in grey')
    expect(await text(entity, id)).toBe('Tiles')
    await saveKeptNotes()
    expect(await text(entity, id)).toBe('Tiles in grey')
    expect((await db.outbox.toArray()).filter((o) => o.entityId === id && o.field === 'description').map((o) => o.value)).toEqual(['Tiles in grey'])
    expect(kept()).toBeNull()
  })

  it('merges with what another device typed since', async () => {
    const id = await noteOf('task')
    const before = (await row('task', id)).notes_doc!
    await typedThenClosed('task', id, ' in grey')
    const theirs = typedBefore(before, 'Call the shop. ')
    server.ops = [{ id: uuid(), entity: 'task', entityId: id, field: 'notes_doc', value: theirs, ts: Date.now() + 50, device: 'mac' } satisfies Op]
    startSync()
    await waitFor(async () => (await text('task', id))?.includes('Call the shop') === true, 'the other edit to arrive')
    await saveKeptNotes()
    expect(await text('task', id)).toBe('Call the shop. Tiles in grey')
  })

  it('gives way to a text written elsewhere later, though it arrives after the start', async () => {
    const id = await noteOf('task')
    await typedThenClosed('task', id, ' in grey')
    const at = (JSON.parse(kept()!) as { at: number }[])[0].at
    const now = Date.now.bind(Date)
    vi.spyOn(Date, 'now').mockImplementation(() => now() + 60_000)
    await saveKeptNotes()
    expect(await text('task', id)).toBe('Tiles in grey')
    server.ops = [{ id: uuid(), entity: 'task', entityId: id, field: 'description', value: 'Order slate', ts: at + 1000, device: 'api' } satisfies Op]
    startSync()
    await waitFor(async () => (await text('task', id)) === 'Order slate', 'the later text to win')
    // The clock the next page starts from did not go back.
    expect((await db.meta.get('hlc'))!.value).toBeGreaterThanOrEqual((await row('task', id))._clock!.notes_doc.ts)
  })

  it('writes nothing when the save had finished', async () => {
    const id = await noteOf('task')
    const doc = typed((await row('task', id)).notes_doc!, ' in grey')
    void whileKept('task', id, { notes_doc: doc }, async () => { await ops.saveNote('task', id, { notes_doc: doc }); return never() })
    await waitFor(async () => (await text('task', id)) === 'Tiles in grey', 'the save')
    const before = await row('task', id)
    await saveKeptNotes()
    expect(await row('task', id)).toEqual(before)
    expect(kept()).toBeNull()
  })

  it('is saved though another one fails, which stays for the next start', async () => {
    const [bad, good] = [await noteOf('task'), await noteOf('project')]
    await typedThenClosed('task', bad, ' in grey')
    await typedThenClosed('project', good, ' in blue')
    const get = vi.spyOn(db.tasks, 'get').mockRejectedValue(new Error('Connection lost'))
    await expect(saveKeptNotes()).rejects.toThrow('Connection lost')
    get.mockRestore()
    expect(await text('project', good)).toBe('Tiles in blue')
    await saveKeptNotes()
    expect(await text('task', bad)).toBe('Tiles in grey')
    expect(kept()).toBeNull()
  })

  it('is dropped when the note is gone', async () => {
    const id = await noteOf('note')
    await typedThenClosed('note', id, ' in grey')
    await db.notes.delete(id)
    await saveKeptNotes()
    expect(await db.notes.get(id)).toBeUndefined()
    expect(kept()).toBeNull()
  })
})

/** Another device's document: `words` typed at the start of the same line. */
function typedBefore(doc: string, words: string): string {
  const d = decodeDoc(doc)!
  const line = d.getXmlFragment([...d.share.keys()].sort().at(-1)!).get(0) as unknown as { get: (i: number) => { insert: (i: number, s: string) => void } }
  line.get(0).insert(0, words)
  return mergeDocs(doc, encodeDoc(d))
}

describe('a save that fails', () => {
  it('is not kept when the note is too large', async () => {
    await expect(whileKept('task', 't1', { notes_doc: 'y1:x' }, refuse(new DocTooLargeError(1)))).rejects.toThrow()
    expect(kept()).toBeNull()
  })

  /** A save of the stored note with ` in grey` added, refused by a database the phone closed. */
  async function failedSave() {
    const id = await noteOf('task')
    const stored = (await row('task', id)).notes_doc!
    const doc = typed(stored, ' in grey')
    await expect(whileKept('task', id, { notes_doc: doc }, refuse(new Error('Connection lost')))).rejects.toThrow()
    expect(kept()).toContain(doc)
    return { id, stored, doc }
  }
  const save = (id: string, doc: string) => whileKept('task', id, { notes_doc: doc }, (patch) => ops.saveNote('task', id, patch))

  it('is kept when the phone closed the database, until the open editor saves again', async () => {
    const { id, doc } = await failedSave()
    await save(await noteOf('task'), doc)
    expect(kept()).toContain(doc)
    await save(id, typed(doc, ' and blue'))
    expect(kept()).toBeNull()
    expect(await text('task', id)).toBe('Tiles in grey and blue')
  })

  it('is kept past a save of the note opened again, which starts without its words', async () => {
    const { id, stored, doc } = await failedSave()
    await save(id, typedBefore(stored, 'Call the shop. '))
    expect(await text('task', id)).toBe('Call the shop. Tiles')
    expect(kept()).toContain(doc)
    await saveKeptNotes()
    expect(await text('task', id)).toBe('Call the shop. Tiles in grey')
    expect(kept()).toBeNull()
  })
})

describe('signing out', () => {
  it('removes the kept text, and a page that closes afterwards keeps none', async () => {
    const id = await noteOf('task')
    await typedThenClosed('task', id, ' in grey')
    expect(kept()).not.toBeNull()
    await clearDeviceData()
    expect(kept()).toBeNull()
    void whileKept('task', id, { notes_doc: 'y1:x' }, never)
    expect(kept()).toBeNull()
  })
})

describe('the open editor', () => {
  async function open() {
    const id = await noteOf('task')
    const app = await render(<NotesEditor note={{ entity: 'task', ...(await row('task', id)), id } as never} readOnly={false} />)
    const el = () => app.container.querySelector('.notes-editor')
    await waitFor(() => !!el() && !!noteViewOf(el()!), 'the editor')
    return { id, app, view: noteViewOf(el()!)! }
  }
  const leave = async () => { let seen: string | null = null; await act(async () => { window.dispatchEvent(new Event('pagehide')); seen = kept() }); return seen as string | null }
  const words = (note: string | null) => projectDoc((JSON.parse(note ?? '[]') as { doc: string }[])[0]?.doc ?? '')

  it('keeps the last words in the same turn as the close', async () => {
    const { id, app, view } = await open()
    await act(async () => { view.dispatch(view.state.tr.insertText(' in grey', 6)) })
    expect(words(await leave())).toBe('Tiles in grey')
    await waitFor(() => kept() === null, 'the save')
    expect(await text('task', id)).toBe('Tiles in grey')
    expect(await leave()).toBeNull()
    await app.unmount()
  })

  it('keeps what was typed in the Markdown source', async () => {
    const { app } = await open()
    await act(async () => { app.container.querySelector<HTMLElement>('button[aria-label*="Markdown"]')!.click() })
    const area = () => app.container.querySelector<HTMLTextAreaElement>('[data-notes-source]')
    await waitFor(() => !!area(), 'the source')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), 'Tiles in blue')
      area()!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(words(await leave())).toBe('Tiles in blue')
    await waitFor(() => kept() === null, 'the save')
    await app.unmount()
  })
})
