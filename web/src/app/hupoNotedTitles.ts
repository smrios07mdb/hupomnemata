// At start, a title whose write a closing page cut off is saved (save-title-on-leave).
import { useEffect } from 'react'
import { saveNotedTitles } from '../lib/hupo/titleJournal'
import { act } from './actionError'

export function useNotedTitles(): void {
  useEffect(() => act(saveNotedTitles(() => import('./titleEdit'))), [])
}
