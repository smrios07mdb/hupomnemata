package push

import (
	"context"
	"fmt"
	"maps"
	"slices"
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

// The list an iPhone asks for leaves out graduated and paused habits, and has a
// habit paused with a date again from its return date, by the user's own day.
func TestAppleDueSkipsPausedAndGraduatedHabits(t *testing.T) {
	e := newAppleEnv(t)
	ctx := context.Background()
	// UTC-5: the return date starts at 05:00 UTC.
	zone := time.FixedZone("", -5*3600)
	e.apple.SetUserZone(func(context.Context, string) *time.Location { return zone })
	habit := func(title string, more map[string]any) map[string]any {
		f := map[string]any{"title": title, "habit": true, "recurrence": "every day", "due": map[string]any{"date": "2026-11-30"}}
		maps.Copy(f, more)
		return f
	}
	e.apply(t, "u1", map[string]map[string]any{
		"task:active":    habit("Read", nil),
		"task:back":      habit("Stretch", map[string]any{"habit_paused": "2026-11-20..2026-11-26 5", "due": map[string]any{"date": "2026-11-26"}}),
		"task:dated":     habit("Run", map[string]any{"habit_paused": "2026-11-24..2026-11-30 5"}),
		"task:open":      habit("Walk", map[string]any{"habit_paused": "2026-11-24..", "habit_graduated_at": 5}),
		"task:graduated": habit("Floss", map[string]any{"habit_graduated_at": 5}),
	})
	d, err := e.apple.Register(ctx, "u1", "sess1", appleInput("phone"))
	if err != nil {
		t.Fatal(err)
	}
	// Reminders at a fixed time, firing at the moment the phone asks.
	n := 0
	due := func(at time.Time) []string {
		t.Helper()
		*e.clock = at
		n++
		for _, task := range []string{"active", "back", "dated", "open", "graduated"} {
			e.reminder(t, "u1", fmt.Sprintf("%s-%d", task, n), task, at.UnixMilli())
		}
		items, err := e.apple.Due(ctx, d)
		if err != nil {
			t.Fatal(err)
		}
		out := []string{}
		for _, it := range items {
			out = append(out, it.TaskID)
		}
		return out
	}
	for _, c := range []struct {
		name string
		at   time.Time
		want []string
	}{
		{"in the pause", time.Date(2026, 11, 26, 14, 0, 0, 0, time.UTC), []string{"active", "back"}},
		{"the evening before the return", time.Date(2026, 11, 30, 4, 0, 0, 0, time.UTC), []string{"active", "back"}},
		{"the return date", time.Date(2026, 11, 30, 14, 0, 0, 0, time.UTC), []string{"active", "back", "dated"}},
	} {
		if got := due(c.at); !slices.Equal(got, c.want) {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}
