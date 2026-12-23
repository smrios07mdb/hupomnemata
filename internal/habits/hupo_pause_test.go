package habits

import (
	"encoding/json"
	"errors"
	"os"
	"slices"
	"testing"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

type pauseCase struct {
	Name, Rule, Due, Today, Until, Error string
	Target                               int
	Period                               string
	Records                              map[string]string
	DueAfter                             string `json:"due_after"`
	Skipped                              []string
	Held                                 bool
	On                                   []struct {
		Day          string
		Streak, Best int
		Paused       bool
	}
	Resume *struct {
		Day, Due string
		Skipped  []string
		Streak   int
	}
}

func skippedDays(id string, tasks []opsync.Entity) []string {
	out := []string{}
	for _, r := range opsync.RecordsOf(id, tasks) {
		if r.State == opsync.RecordSkipped {
			out = append(out, r.Date)
		}
	}
	slices.Sort(out)
	return out
}

func pauseEntity(fields map[string]any) opsync.Entity {
	e := opsync.Entity{}
	for k, v := range fields {
		e[k] = opsync.JSONOf(v)
	}
	return e
}

// TestPauseVectors runs the cases web/src/lib/hupo/habitPause.test.ts runs.
func TestPauseVectors(t *testing.T) {
	b, err := os.ReadFile("../../web/src/lib/hupo/habitPause.vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct{ Cases []pauseCase }
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	if len(v.Cases) < 10 {
		t.Fatalf("only %d cases", len(v.Cases))
	}
	refusals := map[string]error{"date": ErrPauseDate, "long": ErrPauseLong, "ends": ErrPauseEnds}
	for _, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			row := pauseEntity(map[string]any{"id": "h", "title": "Run", "habit": true, "recurrence": c.Rule, "due": map[string]string{"date": c.Due}, "habit_target": c.Target, "habit_period": c.Period})
			tasks := []opsync.Entity{row}
			for d, state := range c.Records {
				tasks = append(tasks, pauseEntity(map[string]any{"id": opsync.OccurrenceID("h", d), "series_id": "h", "occurrence_date": d, "due": map[string]string{"date": d}, "completed_at": 5, "skipped": state == "skipped"}))
			}
			ws, err := PlanPause("h", row, tasks, c.Until, 1000, c.Today)
			if c.Error != "" {
				if !errors.Is(err, refusals[c.Error]) || ws != nil {
					t.Fatalf("err = %v, writes = %v", err, ws)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			row, tasks = lay("h", row, tasks, ws)
			if got := skippedDays("h", tasks); dueDate(row) != c.DueAfter || !slices.Equal(got, c.Skipped) || Held(row) != c.Held {
				t.Fatalf("due %s, skipped %v, held %v", dueDate(row), got, Held(row))
			}
			for _, on := range c.On {
				h := View("h", row, tasks, on.Day, nil, Options{})
				if h.Streak != on.Streak || h.BestStreak != on.Best || h.Paused != on.Paused || (on.Paused && (h.Pending || h.Overdue || h.AtRisk)) {
					t.Errorf("on %s: %+v", on.Day, h)
				}
				if on.Paused && c.Until != "" && (h.PausedUntil == nil || *h.PausedUntil != c.Until) {
					t.Errorf("on %s: paused_until %v", on.Day, h.PausedUntil)
				}
				for _, d := range DaysView("h", row, tasks, c.Today, on.Day, on.Day, nil, Options{}) {
					if on.Paused && (d.State == Missed || d.State == Pending) {
						t.Errorf("on %s: %s is %s", on.Day, d.Date, d.State)
					}
				}
			}
			if c.Resume == nil {
				return
			}
			ws, err = PlanResume("h", row, tasks, 2000, c.Resume.Day)
			if err != nil {
				t.Fatal(err)
			}
			row, tasks = lay("h", row, tasks, ws)
			h := View("h", row, tasks, c.Resume.Day, nil, Options{})
			if got := skippedDays("h", tasks); dueDate(row) != c.Resume.Due || !slices.Equal(got, c.Resume.Skipped) || h.Streak != c.Resume.Streak || h.Paused || IsGraduated(row) {
				t.Fatalf("resumed: due %s, skipped %v, %+v", dueDate(row), got, h)
			}
			if _, err := PlanResume("h", row, tasks, 2000, c.Resume.Day); !errors.Is(err, ErrNotPaused) {
				t.Fatalf("resumed twice: %v", err)
			}
		})
	}
}

func TestParsePause(t *testing.T) {
	for v, ok := range map[string]bool{"2026-10-12..": true, "2026-10-12..2026-10-19 5": true, "": false, "2026-10-12": false, "2026-10-12..2026-10-19": false,
		"2026-10-19..2026-10-12 5": false, "2026-13-12..": false, "2026-10-12.. 5": false, "x..y z": false} {
		p, got := ParsePause(v)
		if got != ok || (ok && p.String() != v) {
			t.Errorf("%q: %+v %v", v, p, got)
		}
	}
}
