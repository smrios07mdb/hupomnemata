// Note attachments (OpenSpec change note-attachments, tasks 2.1 and 2.3): a
// note's files, and files that move with the note in one batch, one Undo.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, setMeta, useDatabase } from './db'
import { noteParent, parentOf, queueLink } from './attachments'
import { applyOps, createProject, deleteProject, mutate, resetDeviceId } from './ops'
import { restoreNote } from './hupo/noteRestore'
import { createNote, noteToTask, setNoteProject } from './noteOps'
import { renameEmbeds } from './noteAttachments'
import { moveNotes } from './noteBulk'
import { activeBody, encodeDoc, newDoc, parseMarkdown, projectDoc, updateBody } from './richtext'
import { undoBatch } from './undo'
import type { Op } from './types'

let run = 0
beforeEach(async () => {
  useDatabase(`note-attachments-${run++}`)
  resetDeviceId()
  await setMeta('userId', 'me')
})

/** A stored file on a note, as another device and the server wrote it. */
async function file(id: string, note: string, opts: { encrypted?: boolean } = {}) {
  let ts = 100
  const op = (field: string, value: unknown, device = 'other'): Op => ({ id: `${id}-${field}`, entity: 'attachment', entityId: id, field, value, ts: ts++, device })
  await applyOps([op('note_id', note), op('author_id', 'me'), op('name', 'boiler.pdf'), op('mime', 'application/pdf'), op('size', 2048), op('sha256', 'ab'),
    op('encrypted', !!opts.encrypted), op('created_at', 5), op('uploaded_at', 9, 'server')])
}

describe('note attachments', () => {
  it('"Attach to a note offline": the row names the note and no task', async () => {
    const note = await createNote({ title: 'Trip to Lisbon' })
    const id = await queueLink(noteParent(note), 'https://example.com/booking.pdf', 'Booking')
    const a = (await db.attachments.get(id))!
    expect(a.note_id).toBe(note)
    expect(a.task_id ?? '').toBe('')
    expect(parentOf(a)).toBe(noteParent(note))
    const out = await db.outbox.toArray()
    expect(out.some((o) => o.entityId === id && o.field === 'task_id')).toBe(false)
  })

  it('"Turn into task": the task takes the files as copies of the same stored file, and Undo brings them back', async () => {
    const note = await createNote({ title: 'Boiler manual', description: 'See ![plate](attachment:a1)' })
    await file('a1', note)
    const r = await noteToTask(note)
    const copies = (await db.attachments.toArray()).filter((a) => a.task_id === r.id && !a.deleted_at)
    expect(copies).toHaveLength(1)
    expect(copies[0].file_id).toBe('a1')
    expect(copies[0].uploaded_at).toBe(9)
    expect((await db.attachments.get('a1'))!.deleted_at).toBeTruthy()
    expect((await db.tasks.get(r.id))!.description).toBe(`See ![plate](attachment:${copies[0].id})`)
    await undoBatch(r.entry!.id)
    expect((await db.attachments.get('a1'))!.deleted_at).toBeNull()
    expect((await db.attachments.get(copies[0].id))!.deleted_at).toBeTruthy()
    expect((await db.notes.get(note))!.deleted_at).toBeNull()
  })

  it('"Move to a shared project": the copy shares the file; an encrypted file stays behind', async () => {
    const shared = await createProject({ name: 'Renovation' })
    await db.memberships.put({ projectId: shared, role: 'editor', members: [] } as never)
    const note = await createNote({ title: 'Kitchen' })
    await file('p1', note)
    await file('e1', note, { encrypted: true })
    const copy = await setNoteProject(note, shared)
    expect(copy).not.toBe(note)
    const moved = (await db.attachments.toArray()).filter((a) => a.note_id === copy && !a.deleted_at)
    expect(moved.map((a) => a.file_id)).toEqual(['p1'])
    expect((await db.attachments.get('e1'))!.deleted_at ?? null).toBeNull()
  })

  it('several notes moved to a shared project keep their files and pictures, and Undo brings both back', async () => {
    const shared = await createProject({ name: 'Renovation' })
    await db.memberships.put({ projectId: shared, role: 'owner', members: [] } as never)
    const kitchen = await createNote({ title: 'Kitchen', description: 'See ![plan](attachment:k1)' })
    const bath = await createNote({ title: 'Bath' })
    await file('k1', kitchen)
    await file('b1', bath)
    await file('b2', bath, { encrypted: true })
    const r = await moveNotes([kitchen, bath], shared, 'Renovation')
    const copyOf = async (title: string) => (await db.notes.toArray()).find((n) => n.title === title && n.project_id === shared && !n.deleted_at)!
    const filesOf = async (id: string) => (await db.attachments.toArray()).filter((a) => a.note_id === id && !a.deleted_at)
    const copy = await copyOf('Kitchen')
    const [plan] = await filesOf(copy.id)
    expect(plan.file_id).toBe('k1')
    expect(copy.description).toBe(`See ![plan](attachment:${plan.id})`)
    expect((await filesOf((await copyOf('Bath')).id)).map((a) => a.file_id)).toEqual(['b1'])
    await undoBatch(r.undoId!)
    expect((await filesOf(kitchen)).map((a) => a.id)).toEqual(['k1'])
    expect((await db.notes.get(kitchen))!.deleted_at).toBeNull()
  })

  it('deleting a shared project: the owner\'s copies of its notes keep their files', async () => {
    const shared = await createProject({ name: 'Renovation' })
    await db.memberships.put({ projectId: shared, role: 'owner', members: [] } as never)
    const note = await createNote({ title: 'Kitchen', description: 'See ![plan](attachment:k1)', project_id: shared })
    await file('k1', note)
    await deleteProject(shared)
    const copy = (await db.notes.toArray()).find((n) => !n.deleted_at)!
    const files = (await db.attachments.toArray()).filter((a) => a.note_id === copy.id && !a.deleted_at)
    expect(files.map((a) => a.file_id)).toEqual(['k1'])
    expect(copy.description).toBe(`See ![plan](attachment:${files[0].id})`)
  })

  it('restoring a note from the Trash brings back the files removed with it, after a deleted project and a move', async () => {
    const shared = await createProject({ name: 'Renovation' })
    const other = await createProject({ name: 'Garden' })
    await db.memberships.put({ projectId: shared, role: 'owner', members: [] } as never)
    await db.memberships.put({ projectId: other, role: 'owner', members: [] } as never)
    const liveFiles = async (note: string) => (await db.attachments.toArray()).filter((a) => a.note_id === note && !a.deleted_at).map((a) => a.id)

    const moved = await createNote({ title: 'Bath' })
    await file('b1', moved)
    await moveNotes([moved], shared, 'Renovation')
    await restoreNote(moved)
    expect(await liveFiles(moved)).toEqual(['b1'])

    // Moved alone, with a clock that advances at every reading: one time for the note and its files.
    const alone = await createNote({ title: 'Hall' })
    await file('h1', alone)
    let tick = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => ++tick)
    await setNoteProject(alone, shared)
    clock.mockRestore()
    await restoreNote(alone)
    expect(await liveFiles(alone)).toEqual(['h1'])

    const note = await createNote({ title: 'Kitchen', project_id: other })
    await file('k1', note)
    await file('old', note)
    // Removed by hand earlier: the note's deletion did not take it, so it stays removed.
    await mutate('attachment', 'old', { deleted_at: 1 })
    await deleteProject(other)
    expect(await liveFiles(note)).toEqual([])
    await restoreNote(note)
    expect((await db.notes.get(note))!.deleted_at).toBeNull()
    expect(await liveFiles(note)).toEqual(['k1'])
  })

  it('a note whose document is longer than its description keeps all its text and its pictures in the copy', async () => {
    const shared = await createProject({ name: 'Renovation' })
    await db.memberships.put({ projectId: shared, role: 'owner', members: [] } as never)
    // Two devices' edits merged to more than 64 KB: only the document holds the later text.
    const shortWith = (f: string) => `![plan](attachment:${f})\n\nSee ![tap](attachment:${f}) here\n\n${'я'.repeat(30_000)}`
    const more = 'ж'.repeat(5_000)
    const tooLong = async (f: string, project: string | null) => {
      const id = await createNote({ title: 'Kitchen', description: shortWith(f), project_id: project })
      const doc = newDoc()
      doc.transact(() => updateBody(activeBody(doc), parseMarkdown(`${shortWith(f)}\n\n${more}`)))
      await applyOps([{ id: `${id}-doc`, entity: 'note', entityId: id, field: 'notes_doc', value: encodeDoc(doc), ts: Date.now() + 100_000, device: 'other' }])
      await file(f, id)
      return id
    }
    const check = async (f: string, from: string, to: string | null) => {
      const copy = (await db.notes.toArray()).find((n) => !n.deleted_at && n.id !== from && (n.project_id ?? null) === to)!
      const [plan] = (await db.attachments.toArray()).filter((a) => a.note_id === copy.id && !a.deleted_at)
      const text = projectDoc(copy.notes_doc ?? '')
      expect(text).toContain(more)
      expect(text).toContain(`![plan](attachment:${plan.id})`)
      expect(text).not.toContain(`attachment:${f})`)
      expect(copy.description).toBe(shortWith(plan.id))
      await mutate('note', copy.id, { deleted_at: 1 })
    }

    const own = await tooLong('k1', null)
    await moveNotes([own], shared, 'Renovation')
    await check('k1', own, shared)

    const single = await tooLong('k2', null)
    await check('k2', single, (await db.notes.get(await setNoteProject(single, shared)))!.project_id!)

    const theirs = await tooLong('k3', shared)
    await deleteProject(shared)
    await check('k3', theirs, null)
  })

  it('renames only the embeds it moved', () => {
    expect(renameEmbeds('![a](attachment:x) ![b](attachment:y) [x](attachment:x)', new Map([['x', 'z']]))).toBe('![a](attachment:z) ![b](attachment:y) [x](attachment:x)')
  })
})
