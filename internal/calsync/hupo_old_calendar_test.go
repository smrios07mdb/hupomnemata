package calsync

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/OpenTodoApp/opentodo/internal/calsync/calsynctest"
	"github.com/OpenTodoApp/opentodo/internal/calsync/graphtest"
)

// A refused delete in a calendar a task has left is not proof that the calendar
// is read-only: the whole account may refuse writes (fork-only).

// moved connects with p1 matched to the calendar "old", which then holds the
// events of the open tasks in open and of those in done. "new" is empty.
func (h *harness) moved(open, done []string) *Connection {
	h.t.Helper()
	h.srv.AddCalendar("old", &calsynctest.Calendar{Name: "Old"})
	h.srv.AddCalendar("new", &calsynctest.Calendar{Name: "New"})
	for _, id := range append(append([]string{}, open...), done...) {
		h.dated(id, "p1", 3)
	}
	c := h.connect(false)
	h.match(c, map[string]string{"p1": h.srv.CalendarURL("old")})
	h.cycle(h.conn(c.ID))
	return c
}

func (h *harness) complete(ids ...string) {
	h.t.Helper()
	for _, id := range ids {
		h.edit("alice", id, map[string]any{"completed_at": h.clock.UnixMilli()})
	}
}

func (h *harness) refusedCycle(c *Connection) {
	h.t.Helper()
	if _, err := h.w.Cycle(h.ctx, h.conn(c.ID)); err == nil || h.conn(c.ID).StoppedReason != ReasonWriteRefused {
		h.t.Fatalf("err = %v, stopped = %q, want %s", err, h.conn(c.ID).StoppedReason, ReasonWriteRefused)
	}
}

func (h *harness) resume(c *Connection) {
	h.t.Helper()
	if err := h.w.Store.Resume(h.ctx, c.ID); err != nil {
		h.t.Fatal(err)
	}
	h.cycle(h.conn(c.ID))
}

// A project matched to another calendar while the account refuses writes: once
// it accepts them again each event exists once and the old calendar is empty.
// shared keeps another project in the old calendar, whose cycle runs after the
// new one's.
func TestAccountRefusesWritesWhileCalendarChanges(t *testing.T) {
	for _, status := range []int{http.StatusMethodNotAllowed, http.StatusForbidden} {
		for _, to := range []string{"new", "work", "new, old still shared"} {
			t.Run(fmt.Sprintf("%d, to %s", status, to), func(t *testing.T) {
				forBothServers(t, func(t *testing.T, h *harness) {
					c := h.moved([]string{"t1"}, []string{"done"})
					targets := map[string]string{"p1": h.srv.CalendarURL("new")}
					var inOld, inNew, inWork []string
					switch to {
					case "new":
						inNew = []string{"t1.ics"}
					case "work": // back to one calendar
						targets, inWork = nil, []string{"t1.ics"}
					default:
						h.dated("t2", "p2", 5)
						h.match(c, map[string]string{"p1": h.srv.CalendarURL("old"), "p2": h.srv.CalendarURL("old")})
						h.cycle(h.conn(c.ID))
						targets["p2"] = h.srv.CalendarURL("old")
						inOld, inNew = []string{"t2.ics"}, []string{"t1.ics"}
					}
					before := h.srv.Members("old")
					h.srv.RefuseWrites = status
					h.match(c, targets)
					h.complete("done")
					h.refusedCycle(c)
					h.wantMembers("old", before...)
					h.srv.RefuseWrites = 0
					h.resume(c)
					h.wantDue("t1", "2026-11-03")
					h.wantMembers("old", inOld...)
					h.wantMembers("new", inNew...)
					h.wantMembers("work", inWork...)
					h.quiet(c)
				})
			})
		}
	}
}

// With nothing new to write, the refused deletes stop nothing and are tried
// again, until the account accepts them.
func TestAccountRefusesWritesWithNothingToWrite(t *testing.T) {
	forBothServers(t, func(t *testing.T, h *harness) {
		c := h.moved(nil, []string{"done"})
		h.srv.RefuseWrites = http.StatusMethodNotAllowed
		h.match(c, map[string]string{"p1": h.srv.CalendarURL("new")})
		h.complete("done")
		for range 2 {
			if n := h.cycle(h.conn(c.ID)); n != (RunCounts{}) {
				t.Fatalf("counts = %+v", n)
			}
		}
		h.wantMembers("old", "done.ics")
		h.srv.RefuseWrites = 0
		h.cycle(h.conn(c.ID))
		h.wantMembers("old")
		h.quiet(c)
	})
}

// A calendar that alone refuses, unknown to discovery, keeps its events until
// the account accepts a write elsewhere: then they are forgotten.
func TestReadOnlyOldCalendarForgottenAfterAWriteElsewhere(t *testing.T) {
	forBothServers(t, func(t *testing.T, h *harness) {
		c := h.moved(nil, []string{"done"})
		h.srv.SetReadOnly("old", true)
		h.match(c, nil)
		h.complete("done")
		h.cycle(h.conn(c.ID))
		h.wantLinks(c, 1)
		h.dated("t2", "", 5)
		h.cycle(h.conn(c.ID))
		h.wantLinks(c, 1) // t2's own
		h.wantMembers("old", "done.ics")
		h.quiet(c)
	})
}

// A password that can only read may make discovery mark every calendar
// read-only: that says nothing about the old one, so its links are kept.
func TestEveryCalendarMarkedReadOnlyKeepsOldLinks(t *testing.T) {
	forBothServers(t, func(t *testing.T, h *harness) {
		c := h.moved([]string{"t1"}, []string{"done"})
		all := func(ro bool) {
			for _, cal := range []string{"work", "old", "new"} {
				h.srv.SetReadOnly(cal, ro)
			}
			if err := h.w.Rediscover(h.ctx, h.conn(c.ID)); err != nil {
				t.Fatal(err)
			}
		}
		all(true)
		h.match(c, map[string]string{"p1": h.srv.CalendarURL("new")})
		h.complete("done")
		h.refusedCycle(c)
		all(false)
		h.resume(c)
		h.wantMembers("old")
		h.wantMembers("new", "t1.ics")
		h.quiet(c)
	})
}

// Refused deletes that fill a run's writes neither hold back the deletes the
// account accepts nor hurry the next check.
func TestManyRefusedDeletes(t *testing.T) {
	h := newHarness(t)
	var done []string
	for i := range MaxWritesPerRun + 1 {
		done = append(done, fmt.Sprintf("done-%03d", i))
	}
	c := h.moved(nil, done)
	h.cycle(h.conn(c.ID)) // the one over the limit
	h.dated("zz", "", 3)
	h.cycle(h.conn(c.ID))
	h.srv.SetReadOnly("old", true)
	h.match(c, nil)
	h.complete(done...)
	if n := h.cycle(h.conn(c.ID)); n.Partial {
		t.Fatalf("counts = %+v, want no hurry", n)
	}
	h.complete("zz")
	if n := h.cycle(h.conn(c.ID)); n.Removed != 1 || n.Partial {
		t.Fatalf("counts = %+v, want the delete in place and no hurry", n)
	}
	h.wantMembers("work")
	h.wantLinks(c, 2) // zz's delete took one of the writes: two strays are left
}

func (h *harness) wantLinks(c *Connection, n int) {
	h.t.Helper()
	links, err := h.w.Store.Links(h.ctx, c.ID)
	if err != nil || len(links) != n {
		h.t.Fatalf("%d links (%v), want %d", len(links), err, n)
	}
}

// The same in Outlook, with every calendar refusing.
func TestGraphAccountRefusesWritesWhileCalendarChanges(t *testing.T) {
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
			h.dated("done", "p1", 4)
			h.match(c, map[string]string{"p1": "cal-old"})
			h.cycle(h.conn(c.ID))
			writable := func(can bool) {
				for _, id := range []string{"cal-work", "cal-old", "cal-new"} {
					ms.SetCanEdit(id, can)
				}
			}
			writable(false)
			to := "cal-new"
			if back {
				h.match(c, nil)
				to = "cal-work"
			} else {
				h.match(c, map[string]string{"p1": to})
			}
			h.complete("done")
			if _, err := h.w.Cycle(h.ctx, h.conn(c.ID)); err == nil || h.conn(c.ID).StoppedReason != ReasonCalendarReadOnly {
				t.Fatalf("err = %v, stopped = %q", err, h.conn(c.ID).StoppedReason)
			}
			writable(true)
			h.resume(c)
			if evs := ms.ByTask("t1"); len(evs) != 1 || evs[0].Calendar != to {
				t.Fatalf("t1 events = %+v, want one in %s", evs, to)
			}
			if evs := ms.ByTask("done"); len(evs) != 0 {
				t.Fatalf("done events = %+v, want none", evs)
			}
			h.quiet(c)
		})
	}
}
