package calsync

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/calfeed"
	"github.com/OpenTodoApp/opentodo/internal/calsync/calsynctest"
	"github.com/OpenTodoApp/opentodo/internal/calsync/graphtest"
)

// A task loses its date only when a complete answer from the calendar that
// held its event shows it gone (fork-only).

// dated creates one of alice's tasks due 2026-11-<day> at 09:00.
func (h *harness) dated(id, project string, day int) {
	h.t.Helper()
	f := map[string]any{"title": "Task " + id, "due": map[string]string{"date": fmt.Sprintf("2026-11-%02d", day), "time": "09:00"}}
	if project != "" {
		f["project_id"] = project
	}
	h.task("alice", id, f)
}

func (h *harness) match(c *Connection, targets map[string]string) {
	h.t.Helper()
	if err := h.w.Store.SetProjectTargets(h.ctx, c.ID, targets); err != nil {
		h.t.Fatal(err)
	}
}

func (h *harness) wantDue(id, date string) {
	h.t.Helper()
	if d := due(h.get("alice", id)); d["date"] != date {
		h.t.Fatalf("%s is due %q, want %q", id, d["date"], date)
	}
}

func (h *harness) wantMembers(cal string, want ...string) {
	h.t.Helper()
	if got := h.srv.Members(cal); strings.Join(got, " ") != strings.Join(want, " ") {
		h.t.Fatalf("%s holds %v, want %v", cal, got, want)
	}
}

func (h *harness) quiet(c *Connection) {
	h.t.Helper()
	if n := h.cycle(h.conn(c.ID)); n != (RunCounts{}) {
		h.t.Fatalf("a cycle with nothing new = %+v", n)
	}
}

// A project given another calendar: its events move, whichever address sorts
// first and whether or not another project still uses the old calendar.
func TestProjectGivenAnotherCalendar(t *testing.T) {
	for _, order := range [][2]string{{"aaa", "zzz"}, {"zzz", "aaa"}} {
		for _, shared := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s to %s, shared %v", order[0], order[1], shared), func(t *testing.T) {
				forBothServers(t, func(t *testing.T, h *harness) {
					from, to := order[0], order[1]
					h.srv.AddCalendar(from, &calsynctest.Calendar{Name: "From"})
					h.srv.AddCalendar(to, &calsynctest.Calendar{Name: "To"})
					h.dated("t1", "p1", 3)
					h.dated("done", "p1", 4)
					h.dated("t2", "p2", 5)
					targets := map[string]string{"p1": h.srv.CalendarURL(from)}
					stay := "work"
					if shared {
						targets["p2"], stay = h.srv.CalendarURL(from), from
					}
					c := h.connect(false)
					h.match(c, targets)
					h.cycle(h.conn(c.ID))
					if h.srv.Get(from, "t1.ics") == "" || h.srv.Get(stay, "t2.ics") == "" {
						t.Fatal("the events were not written")
					}
					targets["p1"] = h.srv.CalendarURL(to)
					h.match(c, targets)
					h.edit("alice", "done", map[string]any{"completed_at": h.clock.UnixMilli()})
					h.cycle(h.conn(c.ID))
					h.wantDue("t1", "2026-11-03")
					h.wantDue("done", "2026-11-04")
					h.wantDue("t2", "2026-11-05")
					h.wantMembers(to, "t1.ics")
					h.wantMembers(stay, "t2.ics")
					if !shared {
						h.wantMembers(from)
					}
					h.quiet(c)
					// The moved event is synced where it is now.
					h.srv.Delete(to, "t1.ics")
					h.cycle(h.conn(c.ID))
					h.wantDue("t1", "")
				})
			})
		}
	}
}

// Back to one calendar: the events of the projects' calendars move into it.
func TestBackToOneCalendar(t *testing.T) {
	forBothServers(t, func(t *testing.T, h *harness) {
		h.srv.AddCalendar("home", &calsynctest.Calendar{Name: "Home"})
		h.dated("t1", "p1", 3)
		h.dated("done", "p1", 4)
		h.dated("t2", "", 5)
		c := h.connect(false)
		h.match(c, map[string]string{"p1": h.srv.CalendarURL("home")})
		h.cycle(h.conn(c.ID))
		h.wantMembers("home", "done.ics", "t1.ics")
		h.match(c, nil)
		h.edit("alice", "done", map[string]any{"completed_at": h.clock.UnixMilli()})
		h.cycle(h.conn(c.ID))
		h.wantDue("t1", "2026-11-03")
		h.wantMembers("home")
		h.wantMembers("work", "t1.ics", "t2.ics")
		h.quiet(c)
	})
}

// An old calendar that can no longer be written keeps its events, and the
// connection goes on: the tasks get events where they go now.
func TestOldCalendarTurnedReadOnly(t *testing.T) {
	for _, back := range []bool{false, true} {
		for _, rediscovered := range []bool{false, true} {
			t.Run(fmt.Sprintf("one calendar %v, rediscovered %v", back, rediscovered), func(t *testing.T) {
				forBothServers(t, func(t *testing.T, h *harness) {
					h.srv.AddCalendar("old", &calsynctest.Calendar{Name: "Old"})
					h.srv.AddCalendar("new", &calsynctest.Calendar{Name: "New"})
					h.dated("t1", "p1", 3)
					h.dated("done", "p1", 4)
					h.dated("t2", "", 5)
					c := h.connect(false)
					h.match(c, map[string]string{"p1": h.srv.CalendarURL("old")})
					h.cycle(h.conn(c.ID))
					h.wantMembers("old", "done.ics", "t1.ics")
					h.srv.SetReadOnly("old", true)
					if rediscovered {
						if err := h.w.Rediscover(h.ctx, h.conn(c.ID)); err != nil {
							t.Fatal(err)
						}
					}
					if back {
						h.match(c, nil)
					} else {
						h.match(c, map[string]string{"p1": h.srv.CalendarURL("new")})
					}
					h.edit("alice", "done", map[string]any{"completed_at": h.clock.UnixMilli()})
					h.cycle(h.conn(c.ID))
					h.wantDue("t1", "2026-11-03")
					h.wantMembers("old", "done.ics", "t1.ics")
					if back {
						h.wantMembers("work", "t1.ics", "t2.ics")
					} else {
						h.wantMembers("new", "t1.ics")
						h.wantMembers("work", "t2.ics")
					}
					h.quiet(c)
				})
			})
		}
	}
}

// A calendar still in use that refuses writes stops the connection as before.
func TestCalendarInUseTurnedReadOnlyStops(t *testing.T) {
	h := newHarness(t)
	h.dated("t1", "", 3)
	c := h.connect(false)
	h.cycle(c)
	h.srv.SetReadOnly("work", true)
	h.edit("alice", "t1", map[string]any{"completed_at": h.clock.UnixMilli()})
	if _, err := h.w.Cycle(h.ctx, h.conn(c.ID)); err == nil || h.conn(c.ID).StoppedReason != ReasonWriteRefused {
		t.Fatalf("err = %v, stopped = %q", err, h.conn(c.ID).StoppedReason)
	}
}

// The same in Outlook.
func TestGraphOldCalendarTurnedReadOnly(t *testing.T) {
	for _, back := range []bool{false, true} {
		t.Run(fmt.Sprintf("one calendar %v", back), func(t *testing.T) {
			h := newHarness(t)
			ms, c := h.microsoft("UTC")
			for _, id := range []string{"cal-old", "cal-new"} {
				ms.AddCalendar(&graphtest.Calendar{ID: id, Name: id, CanEdit: true})
			}
			if err := h.w.Rediscover(h.ctx, c); err != nil {
				t.Fatal(err)
			}
			h.dated("t1", "p1", 3)
			h.match(c, map[string]string{"p1": "cal-old"})
			h.cycle(h.conn(c.ID))
			ms.SetCanEdit("cal-old", false)
			to := "cal-new"
			if back {
				h.match(c, nil)
				to = "cal-work"
			} else {
				h.match(c, map[string]string{"p1": to})
			}
			h.cycle(h.conn(c.ID))
			h.wantDue("t1", "2026-11-03")
			in := map[string]int{}
			for _, ev := range ms.ByTask("t1") {
				in[ev.Calendar]++
			}
			if len(in) != 2 || in["cal-old"] != 1 || in[to] != 1 {
				t.Fatalf("events by calendar = %v, want one in cal-old and one in %s", in, to)
			}
			h.quiet(c)
		})
	}
}

// Appointments of a server that cuts its answers short: all are shown, and
// a list that stays cut is never stored in place of the whole one.
func TestShownCalendarCutShort(t *testing.T) {
	forBothServers(t, func(t *testing.T, h *harness) {
		c := h.connect(false)
		put := func(id string, at time.Time) {
			h.srv.Put("work", id+".ics", event(id, id, "DTSTART:"+at.Format("20060102T150405Z"), "DTEND:"+at.Add(time.Hour).Format("20060102T150405Z"), h.clock))
		}
		shown := func() int {
			t.Helper()
			evs, err := h.w.Feeds.EventsOf(h.ctx, calfeed.Reader{UserID: "alice"}, "2026-08-01", "2027-12-31", false, true)
			if err != nil {
				t.Fatal(err)
			}
			seen := map[string]bool{}
			for _, e := range evs {
				seen[e.Summary] = true
			}
			return len(seen)
		}
		const n = 20
		start := time.Date(2026, 11, 2, 8, 0, 0, 0, time.UTC)
		for i := range n {
			put(fmt.Sprintf("meeting-%02d", i), start.AddDate(0, 0, i))
		}
		h.srv.Limit = 2
		h.cycle(c)
		if got := shown(); got != n {
			t.Fatalf("%d appointments shown, want %d", got, n)
		}
		// Three at one time are more than any answer holds.
		for i := range 3 {
			put(fmt.Sprintf("clash-%d", i), start)
		}
		if _, err := h.w.Cycle(h.ctx, h.conn(c.ID)); reasonOf(err) != ReasonTooLarge && h.conn(c.ID).LastError != ReasonTooLarge {
			t.Fatalf("err = %v, want too_large", err)
		}
		if got := shown(); got != n {
			t.Fatalf("%d appointments shown after a cut list, want the %d of before", got, n)
		}
		h.srv.Limit = 0
		h.cycle(h.conn(c.ID))
		if got := shown(); got != n+3 {
			t.Fatalf("%d appointments shown, want %d", got, n+3)
		}
	})
}

// The same change in Outlook.
func TestGraphProjectGivenAnotherCalendar(t *testing.T) {
	for _, order := range [][2]string{{"cal-a", "cal-z"}, {"cal-z", "cal-a"}} {
		t.Run(order[0]+" to "+order[1], func(t *testing.T) {
			h := newHarness(t)
			ms, c := h.microsoft("UTC")
			for _, id := range order {
				ms.AddCalendar(&graphtest.Calendar{ID: id, Name: id, CanEdit: true})
			}
			if err := h.w.Rediscover(h.ctx, c); err != nil {
				t.Fatal(err)
			}
			h.dated("t1", "p1", 3)
			for _, cal := range order {
				h.match(c, map[string]string{"p1": cal})
				h.cycle(h.conn(c.ID))
				h.wantDue("t1", "2026-11-03")
				if evs := ms.ByTask("t1"); len(evs) != 1 || evs[0].Calendar != cal {
					t.Fatalf("events = %+v, want one in %s", evs, cal)
				}
			}
		})
	}
}

// A calendar server that cuts its answers short, with pages to follow or
// without: the events it left out keep their tasks' dates, and a move or a
// deletion past the cut is still found.
func TestAnswerCutShort(t *testing.T) {
	for _, noNext := range []bool{false, true} {
		t.Run(map[bool]string{false: "pages", true: "no next page"}[noNext], func(t *testing.T) {
			forBothServers(t, func(t *testing.T, h *harness) {
				const n = 7
				for i := 1; i <= n; i++ {
					h.dated(fmt.Sprintf("t%d", i), "", i)
				}
				c := h.connect(false)
				h.cycle(c)
				h.srv.Limit, h.srv.NoNextPage = 2, noNext
				relist := func() {
					// The stored token is refused: the calendar is listed from the start.
					if _, err := h.db.Exec(`UPDATE calsync_connections SET sync_token = 'expired', ctag = '' WHERE id = ?`, c.ID); err != nil {
						t.Fatal(err)
					}
					h.cycle(h.conn(c.ID))
				}
				relist()
				for i := 1; i <= n; i++ {
					h.wantDue(fmt.Sprintf("t%d", i), fmt.Sprintf("2026-11-%02d", i))
				}
				if got := len(h.srv.Members("work")); got != n {
					t.Fatalf("%d events, want %d", got, n)
				}
				// Every event moves and the last is deleted, over several answers.
				move := func(hour int) {
					h.clock = h.clock.Add(time.Hour)
					for i := 1; i < n; i++ {
						h.srv.Put("work", fmt.Sprintf("t%d.ics", i), event(fmt.Sprintf("t%d", i), fmt.Sprintf("Task t%d", i),
							fmt.Sprintf("DTSTART:202612%02dT%02d0000Z", i, hour), fmt.Sprintf("DTEND:202612%02dT%02d3000Z", i, hour), h.clock))
					}
				}
				check := func(hour int) {
					t.Helper()
					for i := 1; i < n; i++ {
						d := due(h.get("alice", fmt.Sprintf("t%d", i)))
						if d["date"] != fmt.Sprintf("2026-12-%02d", i) || d["time"] != fmt.Sprintf("%02d:00", hour) {
							t.Fatalf("t%d due = %v, want 12-%02d at %d:00", i, d, i, hour)
						}
					}
					h.wantDue(fmt.Sprintf("t%d", n), "")
				}
				move(14)
				h.srv.Delete("work", fmt.Sprintf("t%d.ics", n))
				h.cycle(h.conn(c.ID))
				check(14)
				move(16)
				relist()
				check(16)
				h.quiet(c)
			})
		})
	}
}
