package rules

import (
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/settings"
)

// Fork-only tests (Hupomnemata): the time triggers when the clock changes and
// after a pause, and the Tracked time step next to the Trash.

// offset reports the user's zone, as a device's sync does.
func (h *harness) offset(user string, minutes int) {
	h.t.Helper()
	if err := settings.New(h.e.db).Set(h.ctx, "tz_offset:"+user, minutes); err != nil {
		h.t.Fatal(err)
	}
}

func (h *harness) tickAt(at time.Time) {
	h.clock = at
	h.e.Tick(h.ctx)
	h.e.Drain(h.ctx)
}

// The clock goes forward and the phone reports it at 07:10: the routine of
// 07:00, a time that never came on the old clock, still runs, once.
func TestScheduleWhenTheClockGoesForward(t *testing.T) {
	h := newHarness(t)
	h.clock = time.Date(2027, 3, 14, 3, 0, 0, 0, time.UTC)
	h.offset("alice", -300)
	h.rule("alice", "r1", "Morning", `{"kind":"schedule","at":"07:00","weekdays":[1,2,3,4,5,6,7]}`, "", `{"priority":1}`)
	h.task("alice", "t", nil)
	h.tickAt(time.Date(2027, 3, 14, 11, 9, 0, 0, time.UTC))
	if n := len(h.runs("r1")); n != 0 {
		t.Fatalf("ran before 07:00: %d", n)
	}
	h.offset("alice", -240)
	h.tickAt(time.Date(2027, 3, 14, 11, 10, 0, 0, time.UTC))
	if rs := h.runs("r1"); len(rs) != 1 || rs[0].OccurrenceKey != "sched:2027-03-14T07:00" {
		t.Fatalf("runs %+v", rs)
	}
	h.tickAt(time.Date(2027, 3, 14, 12, 10, 0, 0, time.UTC))
	if n := len(h.runs("r1")); n != 1 {
		t.Fatalf("runs %d", n)
	}
}

// A rule turned on after its time today does not run for that time because the
// zone was reported in the same minute.
func TestClockChangeKeepsANewRuleFromThePast(t *testing.T) {
	h := newHarness(t)
	h.clock = time.Date(2027, 3, 14, 3, 0, 0, 0, time.UTC)
	h.offset("alice", -300)
	h.rule("alice", "r0", "Other", `{"kind":"schedule","at":"23:00","weekdays":[1]}`, "", `{"priority":1}`)
	h.tickAt(time.Date(2027, 3, 14, 11, 19, 0, 0, time.UTC))
	h.offset("alice", -240)
	h.clock = h.clock.Add(30 * time.Second)
	h.rule("alice", "r1", "Morning", `{"kind":"schedule","at":"07:00","weekdays":[1,2,3,4,5,6,7]}`, "", `{"priority":1}`)
	h.tickAt(time.Date(2027, 3, 14, 11, 20, 0, 0, time.UTC))
	if rs := h.runs("r1"); len(rs) != 0 {
		t.Fatalf("runs %+v", rs)
	}
}

// The clock goes back: a task due at 09:00 is reached once, not again an hour
// later when the phone reports the new zone.
func TestDueReachedOnceWhenTheClockGoesBack(t *testing.T) {
	h := newHarness(t)
	h.offset("alice", -240)
	h.rule("alice", "due", "Due", `{"kind":"due.reached"}`, "", `{"notify":true}`)
	h.task("alice", "t", map[string]any{"due": map[string]string{"date": "2026-11-01", "time": "09:00"}})
	h.tickAt(time.Date(2026, 11, 1, 12, 59, 0, 0, time.UTC))
	h.tickAt(time.Date(2026, 11, 1, 13, 0, 0, 0, time.UTC))
	if n := len(h.runs("due")); n != 1 {
		t.Fatalf("runs at 09:00: %d", n)
	}
	h.offset("alice", -300)
	h.tickAt(time.Date(2026, 11, 1, 13, 1, 0, 0, time.UTC))
	h.tickAt(time.Date(2026, 11, 1, 14, 0, 0, 0, time.UTC))
	if n := len(h.runs("due")); n != 1 {
		t.Fatalf("the same due was reached %d times", n)
	}
}

// Resuming after Pause all does not run what came due during the pause; the
// next time runs as usual. Resuming what was not paused loses nothing.
func TestResumeDoesNotCatchUp(t *testing.T) {
	h := newHarness(t)
	h.rule("alice", "r1", "Noon", `{"kind":"schedule","at":"13:00","weekdays":[1,2,3,4,5,6,7]}`, "", `{"notify":true}`)
	h.rule("alice", "due", "Due", `{"kind":"due.reached"}`, "", `{"notify":true}`)
	h.task("alice", "t", map[string]any{"due": map[string]string{"date": "2026-10-22"}})
	h.tickAt(h.clock)
	pause := func(on bool) {
		if err := h.e.Store.SetUserPaused(h.ctx, "alice", on); err != nil {
			t.Fatal(err)
		}
	}
	pause(true)
	h.tickAt(time.Date(2026, 10, 25, 12, 0, 0, 0, time.UTC))
	pause(false)
	h.tickAt(time.Date(2026, 10, 25, 12, 1, 0, 0, time.UTC))
	if a, b := len(h.runs("r1")), len(h.runs("due")); a != 0 || b != 0 {
		t.Fatalf("resuming ran the past: %d schedule, %d due", a, b)
	}
	h.clock = time.Date(2026, 10, 25, 13, 0, 30, 0, time.UTC)
	pause(false)
	h.tickAt(time.Date(2026, 10, 25, 13, 1, 0, 0, time.UTC))
	if n := len(h.runs("r1")); n != 1 {
		t.Fatalf("runs after resuming: %d", n)
	}
}

// Tracked time counts what Statistics counts: not the entries of a task in the
// Trash, nor of a project in the Trash.
func TestTrackedTimeLeavesTheTrashOut(t *testing.T) {
	h := newHarness(t)
	h.e.Tools = nil
	h.write("alice", "laptop", "project", "gone", map[string]any{"name": "Gone", "created_at": 1, "deleted_at": nil})
	start := h.clock.Add(-3 * time.Hour).UnixMilli()
	for i, id := range []string{"kept", "trashed", "in-gone"} {
		h.task("alice", id, nil)
		h.write("alice", "phone", "time_entry", "e-"+id, map[string]any{"task_id": id, "user_id": "alice", "started_at": start, "ended_at": start + int64(10*(i+1))*60_000,
			"device_id": "phone", "note": "", "created_at": 1, "deleted_at": nil})
	}
	h.write("alice", "phone", "task", "in-gone", map[string]any{"project_id": "gone"})
	h.write("alice", "phone", "task", "trashed", map[string]any{"deleted_at": 5})
	h.write("alice", "phone", "project", "gone", map[string]any{"deleted_at": 5})
	h.routine("alice", "r1", "Hours", `{"kind":"manual"}`, "", `[{"id":"a","kind":"tracked_time","in":{"period":{"literal":"today"}}}]`)
	res := h.runNow("alice", "r1", "", true)
	if len(res.Steps) != 1 || res.Steps[0].Status != StepOK {
		t.Fatalf("steps %+v", res.Steps)
	}
	if got := previewOf(t, res.Steps[0].Preview); got != 10 {
		t.Fatalf("tracked %v minutes, want 10", got)
	}
}

// previewOf is a number step's output in a test run.
func previewOf(t *testing.T, v any) float64 {
	t.Helper()
	n, ok := v.(float64)
	if !ok {
		t.Fatalf("preview %#v is not a number", v)
	}
	return n
}
