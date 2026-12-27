// Fork (restored-note-files): a standalone note restored from the Trash gets its files back.
import { db } from '../db'
import { mutateMany, type Change } from '../ops'
import type { Note } from '../types'

/**
 * Restore a note, with the files removed in the batch that trashed it (same deletion
 * time): a copy into another sharing scope takes the original's files off it. A file
 * removed at another time stays removed.
 */
export async function restoreNote(id: string): Promise<void> {
  const note = await db.notes.get(id)
  if (!note?.deleted_at) return
  await mutateMany(await planNoteRestore(note), { restore: true })
}

/** The changes of that restore, for a caller that writes them itself (a day opened from the Trash). */
export async function planNoteRestore(note: Pick<Note, 'id' | 'deleted_at'>): Promise<Change[]> {
  const files = await db.attachments.filter((a) => a.note_id === note.id && a.deleted_at === note.deleted_at).toArray()
  return [
    { entity: 'note', entityId: note.id, patch: { deleted_at: null } },
    ...files.map((a): Change => ({ entity: 'attachment', entityId: a.id, patch: { deleted_at: null } })),
  ]
}
