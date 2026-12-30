// The mark on an event whose change did not reach the calendar (OpenSpec change
// hupo-show-every-event). The event's popover holds Retry and Discard.
import { notSavedText } from '../../lib/hupo/notSaved'
import type { CalendarEvent } from '../../lib/types'
import { Icon } from '../../ui'

export function NotSavedMark({ ev }: { ev: CalendarEvent }) {
  const text = notSavedText(ev)
  return text ? <Icon name="triangle-alert" size="xs" label={text} className="text-danger" /> : null
}
