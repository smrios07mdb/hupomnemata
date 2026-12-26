package caldav

import "github.com/OpenTodoApp/opentodo/internal/recurrence"

// LocalRRULE is the RRULE as sent, with a UTC UNTIL read as the day it is where
// the due lives: the reading Rule comes from, for comparing with a stored rule.
func (in *Inbound) LocalRRULE() string { return localUntil(in.RRULE, in.Due) }

// reread reads Rule again once KeepZone has put the task's zone back on a due
// sent in UTC, so the end is a day there. anchor is the due as sent: the rest of
// the rule still means what it meant beside that date.
func (in *Inbound) reread(anchor *Due) {
	if in.Rule == "" || anchor == nil {
		return
	}
	if r, ok := recurrence.FromRRULE(in.LocalRRULE(), anchor.Date); ok {
		in.Rule = r.Canonical()
	}
}
