/*
 * Per-Mac popover state in the web view's `localStorage` (chunk 93): the
 * last tab used. The scratchpad draft lives in `ot/scratch.ts` (with its
 * keys). Never synced. Every access is guarded — without storage the
 * popover still works, it just forgets.
 */

export type PopoverTab = 'today' | 'scratchpad'

export const TAB_KEY = 'hup:mb:tab'

export function readTab(): PopoverTab {
  try {
    return localStorage.getItem(TAB_KEY) === 'scratchpad' ? 'scratchpad' : 'today'
  } catch {
    return 'today'
  }
}

export function saveTab(tab: PopoverTab): void {
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {
    // Storage unavailable: the tab is remembered until restart.
  }
}
