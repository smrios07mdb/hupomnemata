package agenttools

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/habits"
	"github.com/OpenTodoApp/opentodo/internal/ids"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

func (f *fixture) habit(id string) habits.Habit {
	f.t.Helper()
	return f.mustCall(agent("u1"), "get_habit", map[string]any{"id": id})["habit"].(habits.Habit)
}

func (f *fixture) on(day string) {
	f.t.Helper()
	d, err := time.Parse(time.DateOnly, day)
	if err != nil {
		f.t.Fatal(err)
	}
	f.clock = d.Add(12 * time.Hour)
}

func dueOf(e opsync.Entity) string {
	var d struct{ Date string }
	_ = json.Unmarshal(e["due"], &d)
	return d.Date
}

func todayIDs(f *fixture) string {
	b, _ := json.Marshal(f.mustCall(agent("u1"), "today_summary", nil))
	return string(b)
}

// A pause with a date: a skipped week, back by itself, the streak kept.
func TestPauseHabitForAWeek(t *testing.T) {
	f := habitFixture(t)
	if h := f.habit("run"); h.Streak != 2 || h.Paused || h.PausedUntil != nil {
		t.Fatalf("before: %+v", h)
	}
	out := f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run", "until": "2026-10-19"})
	item := out["results"].([]map[string]any)[0]
	if item["status"] != "paused" || item["paused"] != true || item["paused_until"] != "2026-10-19" || item["current_date"] != "2026-10-19" || out["changed"] != 1 {
		t.Fatalf("out = %v", out)
	}
	h := f.habit("run")
	if !h.Paused || h.PausedUntil == nil || *h.PausedUntil != "2026-10-19" || h.Pending || h.Overdue || h.AtRisk || h.Streak != 2 {
		t.Fatalf("paused: %+v", h)
	}
	f.on("2026-10-19")
	if h := f.habit("run"); h.Paused || h.PausedUntil != nil || !h.Pending || h.Overdue || h.Streak != 2 || *h.Current != "2026-10-19" {
		t.Fatalf("back: %+v", h)
	}
	f.mustCall(agent("u1"), "log_habit", map[string]any{"id": "run", "state": "done"})
	if h := f.habit("run"); h.Streak != 3 {
		t.Fatalf("the day it is back: %+v", h)
	}
	// Moving the end while paused, both ways.
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "read", "until": "2026-10-30"})
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "read", "until": "2026-10-22"})
	if h := f.habit("read"); *h.PausedUntil != "2026-10-22" || *h.Current != "2026-10-22" {
		t.Fatalf("shortened: %+v", h)
	}
	f.on("2026-10-22")
	if d := dueOf(f.get("u1", "read")); f.habit("read").Paused || d != "2026-10-22" {
		t.Fatalf("back on the new date: %s", d)
	}
}

// Without an end: listed as paused, in no due list, resumed by hand.
func TestPauseHabitWithoutAnEnd(t *testing.T) {
	f := habitFixture(t)
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run"})
	f.on("2026-10-20")
	list := f.mustCall(agent("u1"), "list_habits", nil)["habits"].([]habits.Habit)
	if len(list) != 2 || list[1].ID != "run" || !list[1].Paused || list[1].PausedUntil != nil || list[1].Current != nil || list[1].Streak != 2 || list[1].GraduatedAt != nil {
		t.Fatalf("list = %+v", list)
	}
	b := todayIDs(f)
	if !json.Valid([]byte(b)) || containsID(b, "run") || !containsID(b, "read") {
		t.Fatalf("today = %s", b)
	}
	f.mustCall(agent("u1"), "resume_habit", map[string]any{"id": "run"})
	if h := f.habit("run"); h.Paused || h.Streak != 2 || *h.Current != "2026-10-20" || !h.Pending {
		t.Fatalf("resumed: %+v", h)
	}
	if !containsID(todayIDs(f), "run") {
		t.Fatal("a resumed habit is due today")
	}
	if _, err := f.call(agent("u1"), "resume_habit", map[string]any{"id": "run"}); toolCode(err) != "not_paused" {
		t.Fatalf("resumed twice: %v", err)
	}
	// Resumed on another day of the pause by a client that only knows graduating:
	// the field alone does not pause a habit.
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run"})
	if _, err := f.sync.ApplyStrict(t.Context(), "u1", []opsync.Op{{ID: ids.New(), Entity: "task", EntityID: "run", Field: "habit_graduated_at", Value: nullRaw, TS: f.sync.ServerTS(), Device: "old-phone"}}); err != nil {
		t.Fatal(err)
	}
	if f.habit("run").Paused {
		t.Fatal("paused by a stale field")
	}
}

func containsID(b, id string) bool {
	var v any
	_ = json.Unmarshal([]byte(b), &v)
	var walk func(any) bool
	walk = func(x any) bool {
		switch y := x.(type) {
		case map[string]any:
			if y["id"] == id {
				return true
			}
			for _, z := range y {
				if walk(z) {
					return true
				}
			}
		case []any:
			return slices.ContainsFunc(y, walk)
		}
		return false
	}
	return walk(v)
}

// Every write carries the assistant's device, and a change set taken back with
// its Base (as the app's Undo does) or with resume_habit restores the habit.
func TestPauseHabitUndo(t *testing.T) {
	for _, until := range []string{"2026-10-19", ""} {
		f := habitFixture(t)
		c := agent("u1")
		before, _ := json.Marshal(f.habit("run"))
		row := f.get("u1", "run")
		a := map[string]any{"id": "run"}
		if until != "" {
			a["until"] = until
		}
		rawArgs, _ := json.Marshal(a)
		p, err := f.reg.Plan(context.Background(), c, "pause_habit", rawArgs, nil)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.reg.Apply(context.Background(), c, p.Changes); err != nil {
			t.Fatal(err)
		}
		for _, ch := range p.Changes {
			for field := range ch.Patch {
				var device string
				if err := f.db.QueryRow(`SELECT device FROM ops WHERE entity_id = ? AND field = ? ORDER BY ts DESC LIMIT 1`, ch.EntityID, field).Scan(&device); err != nil || device != c.Device() {
					t.Fatalf("%s.%s written by %q (%v)", ch.EntityID, field, device, err)
				}
			}
		}
		if !f.habit("run").Paused {
			t.Fatal("not paused")
		}
		var ops []opsync.Op
		for _, ch := range p.Changes {
			back := ch.Base
			if ch.Create {
				back = map[string]json.RawMessage{"deleted_at": raw(stamp())}
			}
			for field, v := range back {
				ops = append(ops, opsync.Op{ID: ids.New(), Entity: "task", EntityID: ch.EntityID, Field: field, Value: v, TS: f.sync.ServerTS(), Device: "dev"})
			}
		}
		if _, err := f.sync.ApplyStrict(context.Background(), "u1", ops); err != nil {
			t.Fatal(err)
		}
		if after, _ := json.Marshal(f.habit("run")); string(after) != string(before) {
			t.Fatalf("undone:\n%s\nbefore:\n%s", after, before)
		}
		// The other way back: the inverse tool, the same day.
		f.mustCall(c, "pause_habit", a)
		f.mustCall(c, "resume_habit", map[string]any{"id": "run"})
		if after, _ := json.Marshal(f.habit("run")); string(after) != string(before) {
			t.Fatalf("resumed:\n%s\nbefore:\n%s", after, before)
		}
		if got := f.get("u1", "run"); string(got["due"]) != string(row["due"]) {
			t.Fatalf("due = %s", got["due"])
		}
	}
}

// A year's pause passes one batch's limit and still applies whole.
func TestPauseHabitForAYear(t *testing.T) {
	f := habitFixture(t)
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run", "until": "2027-10-12"})
	tasks, _ := f.sync.List(t.Context(), "u1", "task", false)
	n := 0
	for _, r := range opsync.RecordsOf("run", tasks) {
		if r.State == opsync.RecordSkipped {
			n++
		}
	}
	if n != 365 || dueOf(f.get("u1", "run")) != "2027-10-12" {
		t.Fatalf("%d skipped, due %s", n, dueOf(f.get("u1", "run")))
	}
	f.mustCall(agent("u1"), "resume_habit", map[string]any{"id": "run"})
	if h := f.habit("run"); h.Paused || *h.Current != "2026-10-12" || h.Streak != 2 {
		t.Fatalf("resumed: %+v", h)
	}
}

func TestPauseHabitRefusals(t *testing.T) {
	f := habitFixture(t)
	before := f.opsOn("task")
	for name, c := range map[string]struct {
		tool, code string
		args       map[string]any
	}{
		"today":        {"pause_habit", "invalid_input", map[string]any{"id": "run", "until": "2026-10-12"}},
		"too long":     {"pause_habit", "invalid_input", map[string]any{"id": "run", "until": "2028-01-01"}},
		"a plain task": {"pause_habit", "not_a_habit", map[string]any{"id": "plain"}},
		"unknown":      {"pause_habit", "not_found", map[string]any{"id": "nope"}},
		"not paused":   {"resume_habit", "not_paused", map[string]any{"id": "run"}},
	} {
		if _, err := f.call(agent("u1"), c.tool, c.args); toolCode(err) != c.code {
			t.Errorf("%s: %v", name, err)
		}
	}
	read := Caller{UserID: "u1", Scope: "read", OwnerAllowsWrites: true, UserAllowsWrites: true}
	if _, err := f.call(read, "pause_habit", map[string]any{"id": "run"}); toolCode(err) != DeniedByScope {
		t.Errorf("read token: %v", err)
	}
	if _, err := f.call(agent("u2"), "pause_habit", map[string]any{"id": "run"}); toolCode(err) != "not_found" {
		t.Errorf("another account: %v", err)
	}
	if after := f.opsOn("task"); after != before {
		t.Fatalf("refusals wrote %d ops", after-before)
	}
}

// An older client knows every field but habit_paused. It syncs a paused habit,
// edits it, logs a day and pushes; nothing of the pause is lost.
func TestOlderClientKeepsAPausedHabit(t *testing.T) {
	f := habitFixture(t)
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run", "until": "2026-10-19"})

	// What that client works out from the rows without the field: the numbers of
	// the skipped records, nothing missed.
	tasks, _ := f.sync.List(t.Context(), "u1", "task", false)
	old := opsync.Entity{}
	for k, v := range f.get("u1", "run") {
		if k != "habit_paused" {
			old[k] = v
		}
	}
	if s := habits.Compute("run", old, tasks, "2026-10-15"); s.Current != 2 || s.Overdue || dueOf(old) != "2026-10-19" {
		t.Fatalf("on an older client: %+v", *s)
	}

	// It renames the habit and logs one day of the pause after all.
	device := func(id string, fields map[string]any) {
		var ops []opsync.Op
		for k, v := range fields {
			ops = append(ops, opsync.Op{ID: ids.New(), Entity: "task", EntityID: id, Field: k, Value: raw(v), TS: f.sync.ServerTS(), Device: "old-phone"})
		}
		if res, err := f.sync.Apply(t.Context(), "u1", ops); err != nil || len(res.Rejected) > 0 {
			t.Fatalf("%v %v", res.Rejected, err)
		}
	}
	device("run", map[string]any{"title": "Run far"})
	device(opsync.OccurrenceID("run", "2026-10-14"), map[string]any{"completed_at": 7, "skipped": false})
	f.on("2026-10-15")
	if h := f.habit("run"); !h.Paused || *h.PausedUntil != "2026-10-19" || h.Untrusted.Title != "Run far" || h.Streak != 3 {
		t.Fatalf("after its edits: %+v", h)
	}
	f.mustCall(agent("u1"), "resume_habit", map[string]any{"id": "run"})
	if h := f.habit("run"); h.Paused || h.Streak != 3 || *h.Current != "2026-10-15" {
		t.Fatalf("resumed: %+v", h)
	}
	if rec := f.get("u1", opsync.OccurrenceID("run", "2026-10-14")); string(rec["skipped"]) != "false" || rec.Deleted() {
		t.Fatalf("the day it logged: %v", rec)
	}
}

// A day logged during a pause without an end moves the due date on; the paused
// days around it are still not missed, while paused and after resuming.
func TestLogDuringAPauseWithoutAnEnd(t *testing.T) {
	f := habitFixture(t)
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run"})
	f.on("2026-10-15")
	f.mustCall(agent("u1"), "log_habit", map[string]any{"id": "run", "date": "2026-10-15", "state": "done"})
	check := func(when string) {
		t.Helper()
		out := f.mustCall(agent("u1"), "get_habit", map[string]any{"id": "run", "from": "2026-10-10"})
		if h := out["habit"].(habits.Habit); h.Streak != 3 || h.AtRisk {
			t.Fatalf("%s: %+v", when, h)
		}
		for _, d := range out["days"].([]habits.DayOut) {
			if d.State == habits.Missed {
				t.Fatalf("%s: %s is missed", when, d.Date)
			}
		}
	}
	check("the day it was logged")
	f.on("2026-10-18")
	check("still paused")
	f.mustCall(agent("u1"), "resume_habit", map[string]any{"id": "run"})
	check("resumed")
	if h := f.habit("run"); h.Paused || *h.Current != "2026-10-18" {
		t.Fatalf("resumed: %+v", h)
	}
}

// Moving the due date by hand during such a pause loses no day either.
func TestScheduleDuringAPauseWithoutAnEnd(t *testing.T) {
	f := habitFixture(t)
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run"})
	f.on("2026-10-15")
	f.mustCall(agent("u1"), "schedule_tasks", map[string]any{"ids": []string{"run"}, "due": map[string]any{"date": "2026-10-17"}})
	if h := f.habit("run"); !h.Paused || h.Streak != 2 {
		t.Fatalf("paused: %+v", h)
	}
	f.mustCall(agent("u1"), "resume_habit", map[string]any{"id": "run"})
	if h := f.habit("run"); h.Streak != 2 || *h.Current != "2026-10-15" {
		t.Fatalf("resumed: %+v", h)
	}
}

// Part of today's amount logged before the pause still counts.
func TestPauseAnAmountHabitPartWay(t *testing.T) {
	f := habitFixture(t)
	f.put("u1", "task", "run", map[string]any{"habit_amount": 8})
	f.mustCall(agent("u1"), "log_habit", map[string]any{"id": "run", "amount": 3})
	before := f.habit("run").Streak
	f.mustCall(agent("u1"), "pause_habit", map[string]any{"id": "run", "until": "2026-10-19"})
	if h := f.habit("run"); h.Streak != before || !h.Paused {
		t.Fatalf("streak %d before, %+v", before, h)
	}
	f.mustCall(agent("u1"), "resume_habit", map[string]any{"id": "run"})
	if h := f.habit("run"); h.Streak != before || *h.Current != "2026-10-12" {
		t.Fatalf("resumed: %+v", h)
	}
}

// A batch refused after an earlier one is stored says so.
func TestPartlyAppliedSaysSo(t *testing.T) {
	f := newFixture(t)
	var ops []opsync.Op
	for range opsync.MaxOpsPerRequest {
		ops = append(ops, opsync.Op{ID: ids.New(), Entity: "task", EntityID: ids.New(), Field: "title", Value: raw("x"), TS: f.sync.ServerTS(), Device: "agent:x"})
	}
	bad := opsync.Op{ID: ids.New(), Entity: "task", EntityID: "bad", Field: "due", Value: raw(7), TS: f.sync.ServerTS(), Device: "agent:x"}
	if _, err := f.reg.applyOps(t.Context(), "u1", append(ops, bad)); toolCode(err) != "partly_applied" {
		t.Fatalf("after a stored batch: %v", err)
	}
	if _, err := f.reg.applyOps(t.Context(), "u1", []opsync.Op{bad}); err == nil || toolCode(err) == "partly_applied" {
		t.Fatalf("alone: %v", err)
	}
}
