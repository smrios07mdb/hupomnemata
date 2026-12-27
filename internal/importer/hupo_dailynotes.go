package importer

// Hupomnemata only (change hupo-import-everything): a daily note's id is made
// from the account and the day, and the server keeps its day only on that id.
// So when another account made the export, its daily notes take the importing
// account's id for their day, and everything that names the old id follows.
// web/src/lib/hupo/dailyNoteImport.ts does the same for an encrypted account.

import (
	"fmt"
	"strings"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// ReasonDailyNote skips an exporter's daily note on a day the importing account
// already has a note for, also when overwriting: the two were written apart.
const ReasonDailyNote = "you already have a daily note for that day"

// hupoMoveDailyNotes rewrites the ids of the exporter's daily notes in every
// row: comments, attachments, Resurface dates and `?note=` links. A row whose
// text holds an old id loses notes_doc, the encoded form of that text; the
// editor builds it again from the text. A note that already has the importing
// account's id for its day counts as the exporter's too: an encrypted
// account's device moves the ids before the upload. A day the file holds under
// both ids is left as it is, so two rows never share one id.
func (pl *planner) hupoMoveDailyNotes(rows []Row) {
	from, to := pl.exportedBy, pl.st.UserID
	pl.dailyNotes = map[string]bool{}
	if from == "" || from == to {
		return
	}
	named := map[string]bool{}
	for _, row := range rows {
		if row.Kind == KindNote {
			named[row.SourceID] = true
		}
	}
	var pairs []string
	for _, row := range rows {
		day := opsync.StringOf(row.Entity["day"])
		if row.Kind != KindNote || day == "" {
			continue
		}
		switch id := opsync.DailyNoteID(to, day); {
		case row.SourceID == id:
			pl.dailyNotes[id] = true
		case row.SourceID == opsync.DailyNoteID(from, day) && !named[id]:
			pairs = append(pairs, row.SourceID, id)
			pl.dailyNotes[id] = true
		}
	}
	if pairs == nil {
		return
	}
	ids := strings.NewReplacer(pairs...)
	for i := range rows {
		row := &rows[i]
		row.SourceID = ids.Replace(row.SourceID)
		for name, value := range row.Entity {
			if next := ids.Replace(string(value)); next != string(value) {
				row.Entity[name] = []byte(next)
				if name == "description" {
					delete(row.Entity, "notes_doc")
				}
			}
		}
	}
}

// hupoKeepDailyNote leaves out an exporter's daily note whose day already has a
// note here, and counts it when its text is not the one here. A device-content
// import carries no text to compare, so there every one is counted.
func (pl *planner) hupoKeepDailyNote(row Row, res *RowResult) bool {
	have := pl.byKind[KindNote][row.SourceID]
	if !pl.dailyNotes[row.SourceID] || have == nil || have.Deleted() {
		return false
	}
	res.Outcome, res.Reason = OutcomeSkip, ReasonDailyNote
	text := opsync.StringOf(row.Entity["description"])
	differs := pl.opts.Content == ContentDevice || text != "" && text != have.String("description")
	if differs && opsync.IsNull(row.Entity["deleted_at"]) {
		pl.dailyKept++
	}
	return true
}

// hupoDailyNote is the file-level note on the daily notes left out.
func (pl *planner) hupoDailyNote() []string {
	n := pl.dailyKept
	if n == 0 {
		return nil
	}
	return []string{fmt.Sprintf("%d %s not imported: you already have a note for that day", n, plural(n, "daily note", "daily notes"))}
}
