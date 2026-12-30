// A note being saved is kept on this device until its write is done (OpenSpec change
// save-note-on-leave). A page that closes never finishes the write, which is a chain of
// database reads; this copy is made at once, and the next start merges what is left of it.
// Loaded with the notes editor, and at a start that finds something left.
import { readJSON, readString, removeItem, writeJSON } from '../deviceStorage'
import { DocTooLargeError } from '../docfields'
import { hlcNow } from '../hlc'
import { resettable } from '../moduleState'
import { PlaintextTooLongError } from '../ops'
import { adds } from '../richtext'
import type { Entity } from '../types'

/** Holds the account's text: sign-out removes it (app/signOut.ts). */
export const UNSAVED_NOTES_KEY = 'opentodo.hupo.unsavedNotes'

/** A note's document as it was being saved, and when. */
export interface UnsavedNote { entity: Entity; id: string; doc: string; at: number }

const read = () => readJSON<UnsavedNote[]>(UNSAVED_NOTES_KEY, [], (v) => (Array.isArray(v) ? (v as UnsavedNote[]) : null))
const write = (list: UnsavedNote[]) => { if (list.length) writeJSON(UNSAVED_NOTES_KEY, list); else removeItem(UNSAVED_NOTES_KEY) }
const same = (a: UnsavedNote, b: UnsavedNote) => a.at === b.at && a.id === b.id && a.entity === b.entity
const forget = (note: UnsavedNote) => write(read().filter((e) => !same(e, note)))

/** The note is too large: saving it again would be refused again. */
const refused = (err: unknown) => err instanceof DocTooLargeError || err instanceof PlaintextTooLongError

// Saves of this page that failed for another reason, such as a database the phone closed.
// They stay for the next start, unless a newer document that holds all of their text is saved:
// an editor opened again starts from the stored note, which lacks it.
let failed: UnsavedNote[] = []
let running: Promise<void> | null = null
resettable('hupoNotedNotes', () => { failed = []; running = null })

/** Runs the save of a note, its document kept on the device until it is done or refused. */
export async function whileKept<P extends { notes_doc?: unknown }>(entity: Entity, id: string, patch: P, save: (patch: P) => Promise<void>): Promise<void> {
  const doc = patch.notes_doc
  // Signed out, here or in another tab: nothing of the account may be stored again.
  if (typeof doc !== 'string' || readString('opentodo.user') === null) return save(patch)
  const note: UnsavedNote = { entity, id, doc, at: hlcNow() }
  const held = failed.filter((f) => f.entity === entity && f.id === id && !adds(doc, f.doc))
  failed = failed.filter((f) => !held.includes(f))
  write([...read().filter((e) => !held.some((f) => same(e, f))), note])
  try {
    await save(patch)
  } catch (err) {
    if (refused(err)) forget(note)
    else failed.push(note)
    throw err
  }
  forget(note)
}

async function replay(): Promise<void> {
  // What a closed page left; a save made while this runs finishes itself.
  const left = read()
  if (!left.length) return
  const { saveWhatIsLeft } = await import('./noteLeft')
  const errors: unknown[] = []
  for (const note of left) {
    // Gone since: another tab saved it, or the account signed out.
    if (!read().some((e) => same(e, note))) continue
    try {
      await saveWhatIsLeft(note)
      forget(note)
    } catch (err) {
      // The others still go; this one is tried again at the next start, unless it was refused.
      if (refused(err)) forget(note)
      errors.push(err)
    }
  }
  if (errors.length) throw errors[0]
}

/** At start: merges the notes a closing page did not finish saving. */
export function saveKeptNotes(): Promise<void> {
  running ??= replay().finally(() => { running = null })
  return running
}
