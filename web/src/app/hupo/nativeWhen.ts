// The time line of an event in the phones' own lists (OpenSpec change hupo-show-every-event):
// they draw no mark, so a change that failed is said there, first, where it is never cut off.
import { notSavedText } from '../../lib/hupo/notSaved'
import type { CalendarEvent } from '../../lib/types'

/** `when`, after "Not saved to your calendar" for a marked event. At most the 60 characters the shell takes. */
export const nativeWhen = (ev: CalendarEvent, when: string): string => [notSavedText(ev), when].filter(Boolean).join(' · ').slice(0, 60)
