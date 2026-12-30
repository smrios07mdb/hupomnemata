// At start, a title or a note whose write a closing page cut off is saved
// (save-title-on-leave, save-note-on-leave).
import { useEffect } from 'react'
import { readString } from '../lib/deviceStorage'
import { saveNotedTitles } from '../lib/hupo/titleJournal'
import { act } from './actionError'

export function useNotedTitles(): void {
  useEffect(() => {
    act(saveNotedTitles(() => import('./titleEdit')))
    // The key of lib/hupo/noteJournal.ts, which loads only when something is left.
    if (readString('opentodo.hupo.unsavedNotes')) act(import('../lib/hupo/noteJournal').then((m) => m.saveKeptNotes()))
  }, [])
}
