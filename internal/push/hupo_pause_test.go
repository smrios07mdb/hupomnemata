package push

import (
	"context"
	"maps"
	"testing"
	"time"
)

// A paused habit sends no reminder, one at a fixed time included, and sends
// them again from the day it is back (hupo-habit-pause).
func TestPausedHabitSendsNoReminder(t *testing.T) {
	e := newTestEnv(t)
	ctx := context.Background()
	s := e.service()
	var got []string
	s.SetReminderHook(func(_ context.Context, r DueReminder) { got = append(got, r.ID) })
	*e.clock = time.Date(2026, 11, 26, 9, 0, 0, 0, time.UTC)
	habit := func(more map[string]any) map[string]any {
		f := map[string]any{"title": "Run", "habit": true, "recurrence": "every day", "due": map[string]any{"date": "2026-11-30"}}
		maps.Copy(f, more)
		return f
	}
	e.apply(t, "u1", map[string]map[string]any{
		"task:dated": habit(map[string]any{"habit_paused": "2026-11-24..2026-11-30 5"}),
		"task:open":  habit(map[string]any{"habit_paused": "2026-11-24..", "habit_graduated_at": 5}),
	})
	e.reminder(t, "u1", "r1", "dated", e.clock.UnixMilli()-1)
	e.reminder(t, "u1", "r2", "open", e.clock.UnixMilli()-1)
	if _, err := s.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	*e.clock = time.Date(2026, 11, 30, 9, 0, 0, 0, time.UTC)
	_, _ = s.Tick(ctx)
	if len(got) != 0 {
		t.Fatalf("reminders of a paused habit: %v", got)
	}
	e.reminder(t, "u1", "r3", "dated", e.clock.UnixMilli()-1)
	_, _ = s.Tick(ctx)
	if len(got) != 1 || got[0] != "r3" {
		t.Fatalf("back on the return date: %v", got)
	}
}
