package httpapi

import (
	"strings"
	"testing"
)

// A repeat's end sent as a UTC moment is compared, on an edit, as the day it is
// where the task lives: an end date saved on the task can be moved by a day.
func TestCaldavUTCUntilEditsAnExistingEnd(t *testing.T) {
	e, c := davSetup(t)
	const due = ";TZID=America/New_York:20261201T090000"
	put := func(until string, want int) {
		t.Helper()
		c.must("PUT", c.cal("inbox")+"z.ics", vtodoBody("z", "SUMMARY:Pills", "DTSTART"+due, "DUE"+due, "RRULE:FREQ=DAILY;UNTIL="+until), want)
	}
	rule := func(want string) {
		t.Helper()
		if got := e.task("z")["recurrence"]; got != want {
			t.Fatalf("rule = %v, want %q", got, want)
		}
	}
	put("20261231", 201)
	rule("every day until 2026-12-31")
	// The end of 30 December in New York, which is 31 December in UTC.
	put("20261231T045959Z", 204)
	rule("every day until 2026-12-30")
	// An end saved a day late is put right by sending the right end again.
	put("20270101", 204)
	rule("every day until 2027-01-01")
	put("20270101T045959Z", 204)
	rule("every day until 2026-12-31")
}

// A rule RRULE cannot say in full is kept when its end comes back unchanged, as
// served or as the UTC moment of the same day.
func TestCaldavUnchangedUntilKeepsTheRule(t *testing.T) {
	for _, recurrence := range []string{"every 3 days after completion until 2030-12-31", "every day for 5 times"} {
		t.Run(recurrence, func(t *testing.T) {
			e, c := davSetup(t)
			resp, out := e.do("POST", "/api/v1/tasks", map[string]any{"title": "Water", "recurrence": recurrence,
				"due": map[string]any{"date": "2030-12-01", "time": "09:00", "tz": "America/New_York"}})
			e.mustStatus(resp, 201, out)
			id := out["id"].(string)
			_, ics := c.must("GET", c.cal("inbox")+id+".ics", "", 200)
			c.must("PUT", c.cal("inbox")+id+".ics", ics, 204)
			if got := e.task(id)["recurrence"]; got != recurrence {
				t.Fatalf("echo: rule = %v", got)
			}
			// The same last day as a UTC moment: the end of it in New York.
			head, tail, ok := strings.Cut(ics, ";UNTIL=")
			if !ok {
				t.Fatalf("served without UNTIL:\n%s", ics)
			}
			day, rest := tail[:8], tail[8:]
			moment := map[string]string{"20301231": "20310101T045959Z", "20301205": "20301206T045959Z"}[day]
			if moment == "" {
				t.Fatalf("served UNTIL = %s", day)
			}
			c.must("PUT", c.cal("inbox")+id+".ics", head+";UNTIL="+moment+rest, 204)
			if got := e.task(id)["recurrence"]; got != recurrence {
				t.Fatalf("UTC end: rule = %v", got)
			}
		})
	}
}

// A zoned task that does not repeat yet is served in UTC, and a repeat added
// with that time still ends on its day in the task's zone.
func TestCaldavAddedRepeatEndsInTheTasksZone(t *testing.T) {
	e, c := davSetup(t)
	resp, out := e.do("POST", "/api/v1/tasks", map[string]any{"title": "Pills",
		"due": map[string]any{"date": "2026-12-28", "time": "21:00", "tz": "America/New_York"}})
	e.mustStatus(resp, 201, out)
	id := out["id"].(string)
	_, ics := c.must("GET", c.cal("inbox")+id+".ics", "", 200)
	const served = "\r\nDUE:20261229T020000Z\r\n"
	if !strings.Contains(ics, served) {
		t.Fatalf("served:\n%s", ics)
	}
	// The end of 31 December in New York.
	c.must("PUT", c.cal("inbox")+id+".ics", strings.Replace(ics, served, served+"RRULE:FREQ=DAILY;UNTIL=20270101T045959Z\r\n", 1), 204)
	got := e.task(id)
	if got["recurrence"] != "every day until 2026-12-31" {
		t.Fatalf("rule = %v", got["recurrence"])
	}
	if d := got["due"].(map[string]any); d["date"] != "2026-12-28" || d["time"] != "21:00" || d["tz"] != "America/New_York" {
		t.Fatalf("due: %v", d)
	}
}
