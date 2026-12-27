package calsync

import (
	"context"
	"sort"
)

// Fork-only: a delete refused in a calendar a task has left. A read-only
// calendar and a password that can only read answer alike, and forgetting the
// link of a calendar that can be written again doubles its events.

// hupoWrites is what one run of a connection, all its calendars, learnt about
// writing.
type hupoWrites struct {
	// wrote are the calendars that accepted a write, by calendarKey.
	wrote map[string]bool
	// refused are the links whose delete was refused, with no event to write in
	// their place: forgotten or kept once the run is over.
	refused []*Link
}

func newHupoWrites() *hupoWrites { return &hupoWrites{wrote: map[string]bool{}} }

func (r *cycle) hupoWrote(calendar string) { r.hupo.wrote[r.c.calendarKey(calendar)] = true }

// hupoRefusedAway reports a delete refused in a calendar other than this
// cycle's: it never stops the connection.
func (r *cycle) hupoRefusedAway(link *Link, err error) bool {
	reason := reasonOf(err)
	return !r.inPlace(link) && (reason == ReasonWriteRefused || reason == ReasonCalendarReadOnly)
}

// hupoReadOnly reports whether discovery marks the calendar of link read-only
// and not every other one with it, as it may for a password that can only read.
func (r *cycle) hupoReadOnly(link *Link) bool {
	marked, writable := false, false
	for _, cal := range r.c.Calendars {
		if !cal.ReadOnly {
			writable = true
		} else if r.c.calendarKey(cal.URL) == r.c.calendarKey(r.calendarOf(link)) {
			marked = true
		}
	}
	return marked && writable
}

// hupoLeave deletes the old event of a task about to be written in this
// cycle's calendar. When that is refused the link stays stored, so the delete
// is tried again, until the link of the new event replaces it.
func (r *cycle) hupoLeave(ctx context.Context, link *Link) error {
	err := r.removeEvent(ctx, link)
	switch {
	case err == nil:
		r.counts.Removed++
		delete(r.links, link.TaskID)
		return r.w.Store.DeleteLink(ctx, r.c.ID, link.TaskID)
	case r.hupoRefusedAway(link, err):
		r.w.Logger().Warn("calendar sync: delete refused in the calendar a task left", "connection", r.c.ID, "calendar", r.calendarOf(link), "reason", reasonOf(err))
		return nil
	}
	return err
}

// hupoDeleteOrder puts the deletes in this cycle's calendar first, so that
// refused ones elsewhere never use up the writes of a run before them.
func (r *cycle) hupoDeleteOrder(ids []string) {
	sort.SliceStable(ids, func(i, j int) bool { return r.inPlace(r.links[ids[i]]) && !r.inPlace(r.links[ids[j]]) })
}

// hupoSettle forgets the links of the refused deletes whose calendar took no
// write in a run where another one did. The others are tried again.
func (w *Worker) hupoSettle(ctx context.Context, c *Connection, writes *hupoWrites) error {
	if len(writes.wrote) == 0 || len(writes.refused) == 0 {
		return nil
	}
	links, err := w.Store.Links(ctx, c.ID)
	if err != nil {
		return err
	}
	for _, l := range writes.refused {
		calendar := firstOf(l.Calendar, c.TargetURL)
		// A later calendar's cycle may have written the task again.
		if now := links[l.TaskID]; now == nil || now.Href != l.Href || writes.wrote[c.calendarKey(calendar)] {
			continue
		}
		w.Logger().Warn("calendar sync: event left in a read-only calendar", "connection", c.ID, "calendar", calendar)
		if err := w.Store.DeleteLink(ctx, c.ID, l.TaskID); err != nil {
			return err
		}
	}
	return nil
}
