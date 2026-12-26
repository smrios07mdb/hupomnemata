package sync

import "encoding/json"

// HupoMovedDates are a series' due, deadline and start moved from the
// occurrence date from to to, keeping the due's time and zone (fork change
// hupo-habit-pause; movedDates for internal/habits).
func HupoMovedDates(row Entity, from, to string) map[string]json.RawMessage {
	return movedDates(row, from, to)
}
