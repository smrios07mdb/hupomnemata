package importer

// Hupomnemata only (change hupo-import-everything): the kinds of an own export
// that the importer's list did not reach, and comments on notes. Like every
// row of an own export they are restored with their ids, so what links to what
// still does.

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// Row kinds restored verbatim from an own export.
const (
	KindFrame           = "frame"
	KindSlot            = "slot"
	KindGoal            = "goal"
	KindGoalLink        = "goal_link"
	KindGoalMetricEntry = "goal_metric_entry"
	KindResurface       = "resurface"
	KindForm            = "form"
)

// hupoOwnKindList is every kind this file adds, habit amounts included.
var hupoOwnKindList = []string{KindFrame, KindSlot, KindHabitTally, KindGoal, KindGoalLink, KindGoalMetricEntry, KindResurface, KindForm}

// hupoUndoKinds are the added kinds an undo tombstones. A Resurface row has no
// tombstone: it stays behind the note the undo removes.
var hupoUndoKinds = []string{KindFrame, KindSlot, KindGoalMetricEntry, KindGoalLink, KindGoal, KindForm}

// hupoOwnDoc is the added collections of an export document.
type hupoOwnDoc struct {
	Frames            []map[string]json.RawMessage `json:"frames"`
	Slots             []map[string]json.RawMessage `json:"slots"`
	HabitTallies      []map[string]json.RawMessage `json:"habit_tallies"`
	Goals             []map[string]json.RawMessage `json:"goals"`
	GoalLinks         []map[string]json.RawMessage `json:"goal_links"`
	GoalMetricEntries []map[string]json.RawMessage `json:"goal_metric_entries"`
	Resurface         []map[string]json.RawMessage `json:"resurface"`
	Forms             []map[string]json.RawMessage `json:"forms"`
}

// hupoReadOwn adds the rows of the added collections, after the tasks and
// notes they point at, and titles the rows a preview would otherwise leave
// untitled. add is the profile's own.
func hupoReadOwn(out *Parsed, doc hupoOwnDoc, add func(kind, titleField string, list []map[string]json.RawMessage)) {
	add(KindFrame, "title", doc.Frames)
	add(KindSlot, "title", doc.Slots)
	add(KindHabitTally, "", doc.HabitTallies)
	add(KindGoal, "title", doc.Goals)
	add(KindGoalLink, "", doc.GoalLinks)
	add(KindGoalMetricEntry, "", doc.GoalMetricEntries)
	add(KindResurface, "", doc.Resurface)
	add(KindForm, "name", doc.Forms)

	titles := map[string]string{}
	for _, r := range out.Rows {
		if r.Kind == KindTask || r.Kind == KindNote || r.Kind == KindGoal {
			titles[r.SourceID] = r.Title
		}
	}
	for i := range out.Rows {
		r := &out.Rows[i]
		ref := func(field string) string { return titles[opsync.StringOf(r.Entity[field])] }
		switch r.Kind {
		case KindComment:
			if opsync.StringOf(r.Entity["note_id"]) != "" {
				r.Title = "Comment: " + ref("note_id")
			}
		case KindHabitTally:
			r.Title = "Habit amount: " + ref("series_id")
		case KindGoalLink:
			r.Title = "Goal link: " + ref("goal_id")
		case KindGoalMetricEntry:
			r.Title = "Goal value: " + ref("goal_id")
		case KindResurface:
			r.Title = "Resurface: " + titles[r.SourceID]
		}
	}
}

// hupoLoadState reads what the account already holds of the added kinds, so a
// row it has is not written twice and a deleted one stays deleted.
func (s *Service) hupoLoadState(ctx context.Context, uid string, st *State) error {
	st.hupo = map[string][]opsync.Entity{}
	for _, kind := range hupoOwnKindList {
		list, err := s.sync.List(ctx, uid, kind, true)
		if err != nil {
			return err
		}
		st.hupo[kind] = list
	}
	return nil
}

// hupoIndex indexes the added kinds and notes which notes the file holds.
func (pl *planner) hupoIndex(rows []Row) {
	pl.hupoMoveDailyNotes(rows)
	for _, kind := range hupoOwnKindList {
		pl.byKind[kind] = map[string]opsync.Entity{}
		for _, e := range pl.st.hupo[kind] {
			pl.byKind[kind][e.String("id")] = e
		}
	}
	pl.fileNotes = map[string]bool{}
	for _, row := range rows {
		if row.Kind == KindNote && row.SourceID != "" {
			pl.fileNotes[row.SourceID] = true
		}
	}
}

// hupoNoteCommentSkip decides a comment of the importing account that is on a
// note (note-passage-comments D1) rather than a task: it comes back when its
// note does. ok is false for any other comment.
func (pl *planner) hupoNoteCommentSkip(e opsync.Entity) (reason string, ok bool) {
	note := e.String("note_id")
	if note == "" || e.String("task_id") != "" {
		return "", false
	}
	if !pl.fileNotes[note] && pl.byKind[KindNote][note] == nil {
		return fmt.Sprintf("note %s is neither in the file nor in your account", note), true
	}
	return "", true
}

// hupoOwnFields adapts a row of an added kind; false leaves it out, with the
// row's outcome set.
func (pl *planner) hupoOwnFields(row Row, fields []field, fileTasks map[string]bool, res *RowResult) ([]field, bool) {
	switch row.Kind {
	case KindNote:
		if pl.hupoKeepDailyNote(row, res) {
			return nil, false
		}
	case KindHabitTally:
		series := opsync.StringOf(row.Entity["series_id"])
		if series != "" && !fileTasks[series] && pl.byKind[KindTask][series] == nil {
			res.Outcome, res.Reason = OutcomeError, fmt.Sprintf("habit %s is neither in the file nor in your account", series)
			return nil, false
		}
	case KindForm:
		// The export holds no logo picture, so the form must not point at one.
		out := fields[:0]
		for _, f := range fields {
			if f.name != "logo" {
				out = append(out, f)
			}
		}
		fields = out
	}
	return fields, true
}

// hupoOwnAuthor says whether comment id, by author, is the person importing:
// the importing account, or the account that made the export (the same person
// restoring into a new account, as for time entries). A comment the account
// already holds under someone else's name stays theirs.
func (pl *planner) hupoOwnAuthor(id, author string) bool {
	if author == pl.st.UserID {
		return true
	}
	if author == "" || author != pl.exportedBy {
		return false
	}
	stored := pl.byKind[KindComment][id]
	return stored == nil || stored.String("author_id") == pl.st.UserID
}

// hupoReauthor puts the importing account where a comment the exporter wrote
// names the exporter: as its author and on its reactions. The exporter's
// reaction on anyone else's comment is not the importing account's.
func (pl *planner) hupoReauthor(row Row, fields []field) (Row, []field) {
	from, to := pl.exportedBy, pl.st.UserID
	if from == "" || from == to || opsync.StringOf(row.Entity["author_id"]) != from {
		return row, fields
	}
	has := map[string]bool{}
	for _, f := range fields {
		has[f.name] = true
	}
	out := fields[:0]
	for _, f := range fields {
		switch f.name {
		case "author_id":
			f.value = raw(to)
		case opsync.ReactionPrefix + from:
			if has[opsync.ReactionPrefix+to] {
				continue
			}
			f.name = opsync.ReactionPrefix + to
		}
		out = append(out, f)
	}
	var folded map[string][]string
	if json.Unmarshal(row.Entity["reactions"], &folded) == nil {
		for _, list := range folded {
			for i := range list {
				if list[i] == from {
					list[i] = to
				}
			}
		}
		row.Entity = maps.Clone(row.Entity)
		row.Entity["reactions"] = raw(folded)
	}
	return row, out
}
