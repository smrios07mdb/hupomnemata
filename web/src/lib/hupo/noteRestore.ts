// Fork (restored-note-files): a standalone note restored from the Trash gets its files back.
import { db } from '../db'
import { mutateMany, type Change } from '../ops'

/**
 * Restore a note, with the files removed in the batch that trashed it (same deletion
 * time): a copy into another sharing scope takes the original's files off it. A file
 * removed at another time stays removed.
 */
export async function restoreNote(id: string): Promise<void> {
  const note = await db.notes.get(id)
  if (!note?.deleted_at) return
  const files = await db.attachments.filter((a) => a.note_id === id && a.deleted_at === note.deleted_at).toArray()
  await mutateMany([
    { entity: 'note', entityId: id, patch: { deleted_at: null } },
    ...files.map((a): Change => ({ entity: 'attachment', entityId: a.id, patch: { deleted_at: null } })),
  ], { restore: true })
}
