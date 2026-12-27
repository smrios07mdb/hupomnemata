// Hupomnemata only (hupo-import-everything): an encrypted account's twin of
// internal/importer/hupo_dailynotes.go. The exporter's daily notes take this
// account's id for their day before the file is split, so the text this device
// writes and the structure the server imports name the same notes.
import { dailyNoteId } from '../dailyNoteId'
import { currentUserId } from '../sharing'

type Row = Record<string, unknown>

/** An own export with another account's daily notes moved to this account's ids. */
export async function moveDailyNotes(doc: Row): Promise<Row> {
  const from = doc.userId
  const me = await currentUserId()
  if (typeof from !== 'string' || !from || !me || from === me || !Array.isArray(doc.notes)) return doc
  const notes = doc.notes as (Row | null)[]
  const named = new Set(notes.map((n) => n?.id)) // a day the file holds under both ids is left as it is
  const ids = new Map<string, string>()
  for (const note of notes) {
    const { id, day } = note ?? {}
    if (typeof id === 'string' && typeof day === 'string' && day && id === dailyNoteId(from, day) && !named.has(dailyNoteId(me, day))) {
      ids.set(id, dailyNoteId(me, day))
    }
  }
  if (ids.size === 0) return doc
  const pattern = new RegExp([...ids.keys()].join('|'), 'g')
  const move = (row: unknown): unknown => {
    const text = JSON.stringify(row)
    const next = text.replace(pattern, (id) => ids.get(id)!)
    if (next === text) return row
    const out = JSON.parse(next) as Row
    // A text that held an old id: its notes_doc still does, so the editor builds it again from the text.
    if (out.description !== (row as Row | null)?.description) delete out.notes_doc
    return out
  }
  return Object.fromEntries(Object.entries(doc).map(([key, value]) => [key, Array.isArray(value) ? value.map(move) : value]))
}
