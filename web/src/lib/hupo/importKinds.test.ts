// hupo-import-everything: an encrypted account's import and readable copy carry
// the kinds they left out, and a note's comment follows its note.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportItem } from '../types'

const { server } = vi.hoisted(() => ({ server: { items: [] as ImportItem[] } }))

vi.mock('../api', () => ({
  ApiError: class extends Error {},
  api: {
    getImportJob: async (id: string) => ({ job: { id, status: 'done', options: {} } }),
    importJobItems: async () => ({ items: server.items }),
    sync: async () => ({ applied: 0, ops: [], cursor: 0, hasMore: false, serverTime: Date.now(), rejected: [] }),
  },
}))

import { dailyNoteId } from '../dailyNoteId'
import { db, setMeta, useDatabase } from '../db'
import { attachJob, prepareImport, saveDraft, splitOwnExport, writeImportContent } from '../importContent'
import { readableDocument } from '../readableExport'

let run = 0
beforeEach(() => {
  server.items = []
  useDatabase(`hupo-import-kinds-${run++}`)
})

const DOC = {
  format: 'opentodo-export', version: 1, userId: 'me',
  frames: [{ id: 'f1', title: 'Deep work', weekdays: '1', source: 'project:p1' }],
  slots: [{ id: 's1', title: 'Admin', task_ids: ['t1'] }],
  habit_tallies: [{ id: 'h1', series_id: 't1', date: '2027-03-01', device: 'laptop', count: 3 }],
  goals: [{ id: 'g1', title: 'Eat from the garden', metric_unit: 'kg', metric_target: 40 }],
  goal_links: [{ id: 'l1', goal_id: 'g1', target_kind: 'habit', target_id: 't1' }],
  goal_metric_entries: [{ id: 'v1', goal_id: 'g1', value: 2.5, note: 'first lettuce' }],
  resurface: [{ id: 'n1', next_day: '2027-04-01', step: 2 }],
  forms: [{ id: 'r1', project_id: 'p1', name: 'Ask the gardener', fields: [{ key: 'what', target: 'title', label: 'What' }] }],
}

describe('an encrypted account', () => {
  it('uploads every added collection without its text and keeps the text to write', () => {
    const { structure, values } = splitOwnExport(DOC)
    for (const key of ['frames', 'slots', 'habit_tallies', 'goals', 'goal_links', 'goal_metric_entries', 'resurface', 'forms']) {
      expect((structure[key] as unknown[]).length, key).toBe(1)
    }
    expect(JSON.stringify(structure)).not.toMatch(/Deep work|Admin|Eat from|"kg"|first lettuce|Ask the gardener|What/)
    expect(values.map((v) => `${v.entity}.${v.field}`).sort()).toEqual(
      ['form.fields', 'form.name', 'frame.title', 'goal.metric_unit', 'goal.title', 'goal_metric_entry.note', 'slot.title'])
    expect(structure.habit_tallies).toEqual(DOC.habit_tallies)
  })

  it('gives the exporter’s daily note this account’s id before the upload, so its text follows', async () => {
    await setMeta('userId', 'me')
    const day = '2027-03-01'
    const theirs = dailyNoteId('them', day)
    const mine = dailyNoteId('me', day)
    const doc = {
      format: 'opentodo-export', version: 1, userId: 'them',
      notes: [
        { id: theirs, day, description: 'Sowed peas.', notes_doc: 'ydoc:v1:BBBB' },
        { id: 'n2', description: `[Monday](?note=${theirs})`, notes_doc: 'ydoc:v1:AAAA' },
      ],
      comments: [{ id: 'c1', note_id: theirs, body: 'Two rows' }],
      resurface: [{ id: theirs, step: 1 }],
    }
    const { split } = await prepareImport(new File([JSON.stringify(doc)], 'export.json'), {}, true)
    expect(JSON.stringify(split)).not.toContain(theirs)
    expect(split?.structure).toMatchObject({ notes: [{ id: mine, day }, { id: 'n2' }], comments: [{ note_id: mine }], resurface: [{ id: mine }] })
    expect(split?.values).toContainEqual({ entity: 'note', id: mine, field: 'description', value: 'Sowed peas.' })
    expect(split?.values).toContainEqual({ entity: 'note', id: 'n2', field: 'description', value: `[Monday](?note=${mine})` })
    // Only the text that held the old id loses its document.
    expect(split?.values.filter((v) => v.field === 'notes_doc')).toEqual([{ entity: 'note', id: mine, field: 'notes_doc', value: 'ydoc:v1:BBBB' }])
  })

  it('reads goals back into the readable copy', async () => {
    const doc = { goals: [{ id: 'g1', title: 'enc:v1:AAAA' }] }
    const out = await readableDocument(doc, {
      encrypted: true, pending: async () => new Set<string>(),
      read: async (entity) => (entity === 'goal' ? [{ id: 'g1', title: 'Eat from the garden' }] : []),
    })
    expect(out.doc.goals).toEqual([{ id: 'g1', title: 'Eat from the garden' }])
    expect(out.missing).toBe(0)
  })

  async function commentOnNote(projectId: string | null) {
    await db.notes.put({ id: 'n1', project_id: projectId } as never)
    await db.comments.put({ id: 'c1', note_id: 'n1' } as never)
    const split = splitOwnExport({ format: 'opentodo-export', comments: [{ id: 'c1', note_id: 'n1', body: 'Check the pH' }] })
    const { clientToken } = await saveDraft(split, {})
    server.items = [{ sourceId: 'c1', entity: 'comment', entityId: 'c1', action: 'created' }]
    await attachJob(clientToken, 'job1')
    return writeImportContent('job1')
  }

  it('writes the text of a comment on a note of the person’s own', async () => {
    expect(await commentOnNote(null)).toMatchObject({ written: 1, notImported: 0 })
  })

  it('never writes into a comment on a note in a shared project', async () => {
    await db.memberships.put({ projectId: 'shared-1', role: 'editor', ownerId: 'other', members: [] } as never)
    expect(await commentOnNote('shared-1')).toMatchObject({ written: 0, notImported: 1 })
  })
})
