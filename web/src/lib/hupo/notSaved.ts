// Which cached events hold a change that failed, so every view can say so (OpenSpec change
// hupo-show-every-event). In the first load: reads the queue only, never the edit code.
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db } from '../db'
import { t } from '../i18n'
import type { CalendarEvent, EventCommand } from '../types'

type Marked = CalendarEvent & { notSaved?: boolean }

const NONE: EventCommand[] = []

/** `events`, the ones with a failed change marked. */
export function useNotSavedMarks(events: CalendarEvent[]): CalendarEvent[] {
  const failed = useLiveQuery(() => db.eventOutbox.filter((c) => !!c.failed).toArray(), [], NONE)
  return useMemo(() => {
    if (!failed.length) return events
    const ids = new Set(failed.map((c) => c.eventId))
    return events.map((ev): Marked => (ids.has(ev.id) ? { ...ev, notSaved: true } : ev))
  }, [events, failed])
}

/** "Not saved to your calendar" for a marked event, else nothing. */
export function notSavedText(ev: CalendarEvent): string {
  return (ev as Marked).notSaved ? t('Not saved to your calendar') : ''
}
