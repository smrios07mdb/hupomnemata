package habits

import (
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// Pausing a habit (fork change hupo-habit-pause; web lib/hupo/habitPause.ts,
// pinned together by hupo/habitPause.vectors.json).
//
// A pause with a return date is written as an away period writes one: a skipped
// record for every scheduled day from today to the day before the return, and
// the series due on its first scheduled day from the return on. Every client
// that knows skipped records reads it right, and nothing has to run on the
// return date. A pause without an end cannot be written out, so it hides the
// habit with habit_graduated_at, which every client keeps out of its lists and
// reminders; resuming writes the skipped records of the days it lasted.
// task.habit_paused only says which of the two holds: "FROM..UNTIL STAMP" or
// "FROM..". STAMP is the completed_at of the records the pause wrote, so
// resuming takes back those and no other skipped day.

// MaxPauseDays is the longest pause with a return date.
const MaxPauseDays = 366

// pauseScan bounds the search for the next scheduled day.
const pauseScan = 5 * 366

// Errors of PlanPause and PlanResume.
var (
	ErrPauseDate = errors.New("the return date is not after today")
	ErrPauseLong = errors.New("the return date is more than a year away")
	ErrPauseEnds = errors.New("the habit has no scheduled day on or after the return date")
	ErrNoDate    = errors.New("the habit has no current date")
	ErrGraduated = errors.New("the habit is graduated")
	ErrContinued = errors.New("a later habit continues this one")
	ErrNotPaused = errors.New("the habit is not paused")
)

// Pause is a stored pause: its first day and the day the habit is back, "" for
// no end.
type Pause struct {
	From, Until string
	stamp       int64
}

func pauseDay(s string) bool { return len(s) == 10 && isoOf(dayOf(s)) == s }

// ParsePause reads a stored habit_paused; ok is false for "" and for any
// malformed value, which reads as no pause.
func ParsePause(v string) (Pause, bool) {
	rng, stamp, stamped := strings.Cut(v, " ")
	from, until, ok := strings.Cut(rng, "..")
	if !ok || !pauseDay(from) {
		return Pause{}, false
	}
	if until == "" {
		return Pause{From: from}, !stamped
	}
	n, err := strconv.ParseInt(stamp, 10, 64)
	if err != nil || !pauseDay(until) || until <= from {
		return Pause{}, false
	}
	return Pause{From: from, Until: until, stamp: n}, true
}

func (p Pause) String() string {
	if p.Until == "" {
		return p.From + ".."
	}
	return p.From + ".." + p.Until + " " + strconv.FormatInt(p.stamp, 10)
}

// PauseOf is the pause that holds for the series row today. The field alone is
// not enough: a client that does not know it may have resumed, graduated or
// moved the habit since.
func PauseOf(row opsync.Entity, today string) (Pause, bool) {
	p, ok := ParsePause(row.String("habit_paused"))
	if !ok || !IsOpen(row) {
		return Pause{}, false
	}
	if p.Until == "" {
		return p, IsGraduated(row)
	}
	return p, !IsGraduated(row) && today < p.Until && dueDate(row) >= p.Until
}

// Paused reports whether the series row is paused today.
func Paused(row opsync.Entity, today string) bool {
	_, ok := PauseOf(row, today)
	return ok
}

func pausable(row opsync.Entity, tasks []opsync.Entity) error {
	if _, ok := Rule(row); !ok || !IsOpen(row) {
		return ErrNotAHabit
	}
	if dueDate(row) == "" {
		return ErrNoDate
	}
	if continued(row, tasks) {
		return ErrContinued
	}
	return nil
}

// PlanPause plans pausing the habit id (stored row row) from today until the
// day until, or without an end for "". A habit already paused gets the new end.
// The series' own write is always the last: a long pause goes in batches, and a
// habit must not read as paused before its days are skipped.
func PlanPause(id string, row opsync.Entity, tasks []opsync.Entity, until string, now int64, today string, opts Options) ([]Write, error) {
	if err := pausable(row, tasks); err != nil {
		return nil, err
	}
	if until != "" && until <= today {
		return nil, ErrPauseDate
	}
	if until != "" && until > AddDays(today, MaxPauseDays) {
		return nil, ErrPauseLong
	}
	var out []Write
	if Paused(row, today) {
		back, err := PlanResume(id, row, tasks, now, today, opts)
		if err != nil {
			return nil, err
		}
		out = back
		row, tasks = lay(id, row, tasks, back)
	} else if IsGraduated(row) {
		return nil, ErrGraduated
	}
	p := Pause{From: today, Until: until, stamp: now}
	patch := map[string]json.RawMessage{"habit_paused": opsync.JSONOf(p.String())}
	if until == "" {
		patch["habit_graduated_at"] = opsync.JSONOf(now)
		return seriesLast(id, mergeWrites(out, []Write{{ID: id, Patch: patch}})), nil
	}
	due := dueDate(row)
	if due < until {
		next := scheduleOf(id, row, tasks).nextFree(until)
		if next == "" {
			return nil, ErrPauseEnds
		}
		maps.Copy(patch, opsync.HupoMovedDates(row, due, next))
	}
	out = mergeWrites(out, measureOf(id, row, tasks, opts).skipDays(id, row, tasks, today, until, now))
	return seriesLast(id, mergeWrites(out, []Write{{ID: id, Patch: patch}})), nil
}

// PlanResume plans ending the pause today: the days before today stay skipped,
// and the habit is due on its first scheduled day from today on.
func PlanResume(id string, row opsync.Entity, tasks []opsync.Entity, now int64, today string, opts Options) ([]Write, error) {
	if err := pausable(row, tasks); err != nil {
		return nil, err
	}
	p, ok := PauseOf(row, today)
	if !ok {
		return nil, ErrNotPaused
	}
	patch := map[string]json.RawMessage{"habit_paused": opsync.JSONOf("")}
	due := dueDate(row)
	var out []Write
	if p.Until == "" {
		patch["habit_graduated_at"] = json.RawMessage("null")
		ws := fill(id, row, tasks, p.From, today, now, opts)
		maps.Copy(ws[len(ws)-1].Patch, patch)
		return ws, nil
	}
	// A scheduled day with part of its amount logged was not skipped: it is due again too.
	first := ""
	if m := measureOf(id, row, tasks, opts); m.records[today] == Partial && m.sched(today) {
		first = today
	}
	for _, piece := range opsync.Lineage(id, row, tasks) {
		for _, r := range opsync.RecordsOf(piece.ID, tasks) {
			if r.State != opsync.RecordSkipped || r.Date < today || r.Date >= p.Until || int64(r.Task.Number("completed_at")) != p.stamp {
				continue
			}
			out = append(out, Write{ID: r.ID, Patch: map[string]json.RawMessage{"deleted_at": opsync.JSONOf(now)}})
			if first == "" || r.Date < first {
				first = r.Date
			}
		}
	}
	if first != "" && first < due {
		maps.Copy(patch, opsync.HupoMovedDates(row, due, first))
	}
	return append(out, Write{ID: id, Patch: patch}), nil
}

// fill are the writes of a pause without an end written out to the day before
// back: its days skipped, and due from back on, whatever moved the due date
// since (a day logged during the pause, a date set by hand). A rule with no day
// left has its days skipped all the same and keeps its due date. The series' own
// write is last.
func fill(id string, row opsync.Entity, tasks []opsync.Entity, from, back string, now int64, opts Options) []Write {
	patch := map[string]json.RawMessage{}
	due := dueDate(row)
	if next := scheduleOf(id, row, tasks).nextFree(back); next != "" && next != due {
		maps.Copy(patch, opsync.HupoMovedDates(row, due, next))
	}
	out := measureOf(id, row, tasks, opts).skipDays(id, row, tasks, from, back, now)
	return append(out, Write{ID: id, Patch: patch})
}

// nextFree is the first scheduled day from from on without a record, or "".
func (m *measure) nextFree(from string) string {
	for z, i := dayOf(from), 0; i < pauseScan; z, i = z+1, i+1 {
		d := isoOf(z)
		if _, has := m.records[d]; !has && m.sched(d) {
			return d
		}
	}
	return ""
}

// skipDays are the skipped records of the scheduled days from from to the day
// before to that have no record and no logged amount (measureOf), none before the
// habit's first day.
func (m *measure) skipDays(id string, row opsync.Entity, tasks []opsync.Entity, from, to string, now int64) []Write {
	var out []Write
	first := firstDay(dueDate(row), m.records)
	for z, end := dayOf(max(from, first)), dayOf(to); z < end; z++ {
		d := isoOf(z)
		if _, has := m.records[d]; has || !m.sched(d) {
			continue
		}
		piece, src := m.partOf(d).id, row
		if piece != id {
			for _, t := range tasks {
				if t.String("id") == piece {
					src = t
				}
			}
		}
		rec := opsync.HabitRecordFields(src, piece, d, now)
		rec["completed_at"], rec["skipped"] = opsync.JSONOf(now), json.RawMessage("true")
		out = append(out, Write{ID: opsync.OccurrenceID(piece, d), Create: true, Patch: rec})
	}
	return out
}

// mergeWrites is a followed by b, one write per task, b's fields winning.
func mergeWrites(a, b []Write) []Write {
	at := map[string]int{}
	var out []Write
	for _, w := range append(slices.Clone(a), b...) {
		if i, ok := at[w.ID]; ok {
			patch := maps.Clone(out[i].Patch)
			maps.Copy(patch, w.Patch)
			out[i].Patch, out[i].Create = patch, out[i].Create || w.Create
			continue
		}
		at[w.ID] = len(out)
		out = append(out, w)
	}
	return out
}

// seriesLast is ws with the series' own write at the end.
func seriesLast(id string, ws []Write) []Write {
	i := slices.IndexFunc(ws, func(w Write) bool { return w.ID == id })
	return append(slices.Delete(slices.Clone(ws), i, i+1), ws[i])
}

// lay is the row and the tasks as they stand after the writes.
func lay(id string, row opsync.Entity, tasks []opsync.Entity, ws []Write) (opsync.Entity, []opsync.Entity) {
	by := map[string]Write{}
	for _, w := range ws {
		by[w.ID] = w
	}
	merge := func(e opsync.Entity, w Write) opsync.Entity {
		out := opsync.Entity{"id": opsync.JSONOf(w.ID)}
		maps.Copy(out, e)
		maps.Copy(out, w.Patch)
		return out
	}
	if w, ok := by[id]; ok {
		row = merge(row, w)
	}
	out := make([]opsync.Entity, 0, len(tasks)+len(ws))
	seen := map[string]bool{id: true}
	for _, t := range tasks {
		tid := t.String("id")
		seen[tid] = true
		if w, ok := by[tid]; ok {
			t = merge(t, w)
		}
		out = append(out, t)
	}
	for _, w := range ws {
		if !seen[w.ID] {
			out = append(out, merge(nil, w))
		}
	}
	return row, out
}

// Shown is the row and the tasks a habit's numbers and days read today: a pause
// without an end as if it were written out to tomorrow, so its days read as
// skipped; any other habit as it is stored.
func Shown(id string, row opsync.Entity, tasks []opsync.Entity, today string, opts Options) (opsync.Entity, []opsync.Entity) {
	p, ok := PauseOf(row, today)
	if !ok || p.Until != "" || pausable(row, tasks) != nil {
		return row, tasks
	}
	ws := fill(id, row, tasks, p.From, AddDays(today, 1), 1, opts)
	ws[len(ws)-1].Patch["habit_graduated_at"] = json.RawMessage("null")
	return lay(id, row, tasks, ws)
}

// pausedView is View for a habit paused today: its numbers as they stood, and
// nothing pending, overdue or at risk. ok is false for any other habit.
func pausedView(id string, row opsync.Entity, tasks []opsync.Entity, today string, text TextOf, opts Options) (Habit, bool) {
	p, ok := PauseOf(row, today)
	if !ok {
		return Habit{}, false
	}
	shown, tasks := Shown(id, row, tasks, today, opts)
	shown = maps.Clone(shown)
	shown["habit_paused"], shown["habit_graduated_at"] = opsync.JSONOf(""), json.RawMessage("null")
	h := View(id, shown, tasks, today, text, opts)
	h.Paused, h.Pending, h.Overdue, h.AtRisk = true, false, false, false
	if p.Until == "" {
		h.Current = nil
	} else {
		h.PausedUntil = &p.Until
	}
	return h, true
}

// metOrPaused leaves the periods out of a target habit's history that were not
// met and hold a skipped day: they neither break the streak nor count.
func metOrPaused(periods []string, met func(string) bool, records map[string]string, period string, ws int) []string {
	return slices.DeleteFunc(periods, func(p string) bool { return !met(p) && pausedIn(records, p, period, ws) })
}

// pausedIn reports a skipped day in the period starting on start.
func pausedIn(records map[string]string, start, period string, ws int) bool {
	for d, r := range records {
		if r == Skipped && PeriodStart(d, period, ws) == start {
			return true
		}
	}
	return false
}

// Held reports a habit paused without an end: nothing lists its due date.
func Held(row opsync.Entity) bool {
	p, ok := ParsePause(row.String("habit_paused"))
	return ok && p.Until == "" && IsGraduated(row)
}
