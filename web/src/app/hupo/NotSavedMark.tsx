// The mark on an event whose change did not reach the calendar (OpenSpec change
// hupo-show-every-event). The event's popover holds Retry and Discard.
import { notSavedText } from '../../lib/hupo/notSaved'
import type { CalendarEvent } from '../../lib/types'
import { Icon } from '../../ui'

export function NotSavedMark({ ev }: { ev: CalendarEvent }) {
  const text = notSavedText(ev)
  if (!text) return null
  return (
    <span className="inline-flex shrink-0 text-danger" data-not-saved>
      <Icon name="triangle-alert" size="xs" />
      <span className="sr-only">{text}</span>
    </span>
  )
}
