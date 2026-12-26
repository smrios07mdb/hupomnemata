package calfeed

import (
	"reflect"
	"strings"
	"testing"
)

// Calendars name a cancelled or moved occurrence in another form than the
// series' own start: Outlook writes a zoned midnight for an all-day series.
// The occurrence must still go, or move, and never show at both places.
func TestCancelledAndMovedInAnotherForm(t *testing.T) {
	const (
		allDay = "DTSTART;VALUE=DATE:20260601\nRRULE:FREQ=WEEKLY;COUNT=3"
		timed  = "DTSTART;TZID=Europe/Berlin:20260601T090000\nDURATION:PT1H\nRRULE:FREQ=WEEKLY;COUNT=3"
	)
	dates := []string{"2026-06-01..2026-06-02", "2026-06-15..2026-06-16"}
	times := []string{"2026-06-01 07:00Z", "2026-06-15 07:00Z"}
	for _, c := range []struct {
		name, series, change string
		want                 []string
	}{
		{"all-day series, zoned EXDATE", allDay + "\nEXDATE;TZID=W. Europe Standard Time:20260608T000000", "", dates},
		{"all-day series, floating EXDATE", allDay + "\nEXDATE:20260608T000000", "", dates},
		{"all-day series, UTC midnight EXDATE", allDay + "\nEXDATE:20260608T000000Z", "", dates},
		{"timed series, floating EXDATE", timed + "\nEXDATE:20260608T090000", "", times},
		{"timed series, date EXDATE", timed + "\nEXDATE;VALUE=DATE:20260608", "", times},
		{"all-day series, moved by a zoned RECURRENCE-ID", allDay,
			"RECURRENCE-ID;TZID=W. Europe Standard Time:20260608T000000\nDTSTART;VALUE=DATE:20260609",
			[]string{dates[0], "2026-06-09..2026-06-10", dates[1]}},
		{"timed series, moved by a date RECURRENCE-ID", timed,
			"RECURRENCE-ID;VALUE=DATE:20260608\nDTSTART;TZID=Europe/Berlin:20260609T110000\nDURATION:PT1H",
			[]string{times[0], "2026-06-09 09:00Z", times[1]}},
		{"timed series, cancelled by a floating RECURRENCE-ID", timed,
			"RECURRENCE-ID:20260608T090000\nDTSTART;TZID=Europe/Berlin:20260608T090000\nSTATUS:CANCELLED", times},
	} {
		t.Run(c.name, func(t *testing.T) {
			ics := "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nSUMMARY:x\n" + c.series + "\nEND:VEVENT\n"
			if c.change != "" {
				ics += "BEGIN:VEVENT\nUID:a\nSUMMARY:x\n" + c.change + "\nEND:VEVENT\n"
			}
			cal, err := ParseCalendar([]byte(strings.ReplaceAll(ics+"END:VCALENDAR\n", "\n", "\r\n")))
			if err != nil {
				t.Fatal(err)
			}
			occ, warnings := Expand(cal.Events, win("2026-05-25", "2026-07-01"), 0)
			if got := starts_(occ); !reflect.DeepEqual(got, c.want) || len(warnings) > 0 {
				t.Errorf("got %v %v, want %v", got, warnings, c.want)
			}
		})
	}
}
