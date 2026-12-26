// Fork-only (Hupomnemata P11b, OpenSpec hupo-outlook-cancelled). Outlook's
// published calendars keep a cancelled meeting as STATUS:CONFIRMED, renamed
// "Canceled: …" and shown as free (TRANSP:TRANSPARENT). Marking it Cancelled
// before expansion hides it the way STATUS:CANCELLED is hidden; a cancelled
// override then removes its instance instead of bringing back the series' one.
// Called from one line in Fetch (fetch.go); the upstream merge keeps that line.

package calfeed

import "strings"

// hupoMarkOutlookCancelled marks free events titled "Canceled:" or
// "Cancelled:" (any case) as cancelled. A busy event with that title stays.
func hupoMarkOutlookCancelled(events []Event) {
	for i := range events {
		ev := &events[i]
		if !ev.Free {
			continue
		}
		s := strings.ToLower(strings.TrimSpace(ev.Summary))
		if strings.HasPrefix(s, "canceled:") || strings.HasPrefix(s, "cancelled:") {
			ev.Cancelled = true
		}
	}
}
