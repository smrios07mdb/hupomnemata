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
	Amount                               float64
	Tallies                              map[string]float64
	Logged                               *struct{ Date, Due string }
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
			row := pauseEntity(map[string]any{"id": "h", "title": "Run", "habit": true, "recurrence": c.Rule, "due": map[string]string{"date": c.Due}, "habit_target": c.Target, "habit_period": c.Period, "habit_amount": c.Amount})
			opts := Options{}
			for d, n := range c.Tallies {
				opts.Tallies = append(opts.Tallies, pauseEntity(map[string]any{"id": d, "series_id": "h", "date": d, "count": n}))
			}
			tasks := []opsync.Entity{row}
			for d, state := range c.Records {
				tasks = append(tasks, pauseEntity(map[string]any{"id": opsync.OccurrenceID("h", d), "series_id": "h", "occurrence_date": d, "due": map[string]string{"date": d}, "completed_at": 5, "skipped": state == "skipped"}))
			}
			ws, err := PlanPause("h", row, tasks, c.Until, 1000, c.Today, opts)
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
			if ws[len(ws)-1].ID != "h" {
				t.Fatal("the series is not written last")
			}
			if c.Logged != nil {
				row, tasks = lay("h", row, tasks, []Write{
					{ID: opsync.OccurrenceID("h", c.Logged.Date), Create: true, Patch: pauseEntity(map[string]any{"series_id": "h", "occurrence_date": c.Logged.Date, "due": map[string]string{"date": c.Logged.Date}, "completed_at": 7})},
					{ID: "h", Patch: pauseEntity(map[string]any{"due": map[string]string{"date": c.Logged.Due}})},
				})
			}
			for _, on := range c.On {
				h := View("h", row, tasks, on.Day, nil, opts)
				if h.Streak != on.Streak || h.BestStreak != on.Best || h.Paused != on.Paused || (on.Paused && (h.Pending || h.Overdue || h.AtRisk)) {
					t.Errorf("on %s: %+v", on.Day, h)
				}
				if on.Paused && c.Until != "" && (h.PausedUntil == nil || *h.PausedUntil != c.Until) {
					t.Errorf("on %s: paused_until %v", on.Day, h.PausedUntil)
				}
				for _, d := range DaysView("h", row, tasks, c.Today, on.Day, on.Day, nil, opts) {
					if on.Paused && (d.State == Missed || d.State == Pending) {
						t.Errorf("on %s: %s is %s", on.Day, d.Date, d.State)
					}
				}
			}
			if c.Resume == nil {
				return
			}
			ws, err = PlanResume("h", row, tasks, 2000, c.Resume.Day, opts)
			if err != nil {
				t.Fatal(err)
			}
			row, tasks = lay("h", row, tasks, ws)
			h := View("h", row, tasks, c.Resume.Day, nil, opts)
			if got := skippedDays("h", tasks); dueDate(row) != c.Resume.Due || !slices.Equal(got, c.Resume.Skipped) || h.Streak != c.Resume.Streak || h.Paused || IsGraduated(row) {
				t.Fatalf("resumed: due %s, skipped %v, %+v", dueDate(row), got, h)
			}
			if _, err := PlanResume("h", row, tasks, 2000, c.Resume.Day, opts); !errors.Is(err, ErrNotPaused) {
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

// Making a short pause long still writes the series last, after every new day.
func TestLongerPauseWritesTheSeriesLast(t *testing.T) {
	row := pauseEntity(map[string]any{"id": "h", "habit": true, "recurrence": "every day", "due": map[string]string{"date": "2026-10-12"}})
	ws, err := PlanPause("h", row, nil, "2026-10-14", 1000, "2026-10-12", Options{})
	if err != nil {
		t.Fatal(err)
	}
	row, tasks := lay("h", row, nil, ws)
	ws, err = PlanPause("h", row, tasks, "2027-02-01", 2000, "2026-10-12", Options{})
	if err != nil {
		t.Fatal(err)
	}
	at := slices.IndexFunc(ws, func(w Write) bool { return w.ID == "h" })
	if at != len(ws)-1 || len(ws) != 113 {
		t.Fatalf("the series is write %d of %d", at, len(ws))
	}
	row, tasks = lay("h", row, tasks, ws)
	if p, ok := PauseOf(row, "2026-10-12"); !ok || p.Until != "2027-02-01" || len(skippedDays("h", tasks)) != 112 {
		t.Fatalf("%+v, %d days", p, len(skippedDays("h", tasks)))
	}
}

// OpenTodo 1.31 habits to avoid keep their anchor date, so a pause, which moves
// the date, is refused.
func TestAnAvoidHabitCannotBePaused(t *testing.T) {
	row := opsync.Entity{
		"habit": json.RawMessage("true"), "habit_mode": opsync.JSONOf(ModeAvoid),
		"recurrence": opsync.JSONOf("every day"), "due": opsync.JSONOf(map[string]string{"date": "2026-10-01"}),
	}
	for _, until := range []string{"", "2026-10-20"} {
		if _, err := PlanPause("h1", row, []opsync.Entity{}, until, 1, "2026-10-14", Options{}); !errors.Is(err, ErrPauseAvoid) {
			t.Errorf("until %q: %v", until, err)
		}
	}
}
