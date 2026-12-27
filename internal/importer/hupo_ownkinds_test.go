package importer

// Hupomnemata only (change hupo-import-everything). The round trip of every
// kind is in internal/httpapi/hupo_export_import_test.go; here are the rules.

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// Comments of the account that made the export come back as the importing
// account's; anyone else's stay out.
func TestHupoExporterCommentsBecomeYours(t *testing.T) {
	h := newHarness(t)
	file := func(body string) string {
		return fmt.Sprintf(`{"format":"opentodo-export","version":1,"userId":"them",
		"tasks":[{"id":"t1","title":"Buy seeds"}],"notes":[{"id":"n1","title":"Soil"}],
		"comments":[
		{"id":"c1","task_id":"t1","author_id":"them","body":%q,"reactions":{"heart":["them","friend"]}},
		{"id":"c2","note_id":"n1","author_id":"them","body":"On the note"},
		{"id":"c3","note_id":"n1","author_id":"friend","body":"Not mine"},
		{"id":"c4","note_id":"gone","author_id":"them","body":"No note"}]}`, body)
	}
	plan, err := h.svc.Preview(context.Background(), h.uid, []byte(file("On the task")), Options{})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(plan.Notes, "2 comments imported, 1 by another person not imported") {
		t.Errorf("notes %v", plan.Notes)
	}
	if errs := plan.Errors(); len(errs) != 1 || !strings.Contains(errs[0].Reason, "note gone") {
		t.Errorf("errors %v", errs)
	}
	if job := h.run(file("On the task"), Options{}); job.Status != StatusDone {
		t.Fatalf("job %+v", job)
	}
	got := map[string]string{}
	for _, c := range h.list("comment", false) {
		if a := c.String("author_id"); a != h.uid {
			t.Errorf("comment %s: author %q", c.String("id"), a)
		}
		got[c.String("id")] = c.String("body")
	}
	if len(got) != 2 || got["c2"] != "On the note" {
		t.Fatalf("comments %v", got)
	}
	var reactions []string
	for _, c := range h.list("comment", false) {
		if c.String("id") == "c1" {
			_ = json.Unmarshal(c["reactions."+h.uid], &reactions)
		}
	}
	if !slices.Equal(reactions, []string{"heart"}) {
		t.Errorf("own reaction %v", reactions)
	}
	// Overwrite writes the newer text and never changes an author.
	job := h.run(file("Edited"), Options{Existing: "overwrite"})
	if job.Status != StatusDone || job.Totals.Refused != 0 {
		t.Fatalf("overwrite %+v", job)
	}
}

// Your own comment in another account's export keeps your reactions only: the
// exporter's reaction on it never becomes yours.
func TestHupoExporterReactionOnYourComment(t *testing.T) {
	h := newHarness(t)
	file := func(body string) string {
		return fmt.Sprintf(`{"format":"opentodo-export","version":1,"userId":"them",
		"tasks":[{"id":"t1","title":"Buy seeds"}],
		"comments":[{"id":"c1","task_id":"t1","author_id":%q,"body":%q,"reactions":{"heart":["them"]}}]}`, h.uid, body)
	}
	// First as a comment the account lacks, then over the one it now holds.
	for _, body := range []string{"Mine", "Edited"} {
		if job := h.run(file(body), Options{Existing: "overwrite"}); job.Status != StatusDone {
			t.Fatalf("job %+v", job)
		}
		got := h.list("comment", false)
		if len(got) != 1 || got[0].String("body") != body || got[0]["reactions."+h.uid] != nil {
			t.Fatalf("%s: comments %v", body, got)
		}
	}
}

// The exporter's daily note takes your id for that day, and your own note of
// that day is never written over.
func TestHupoExporterDailyNote(t *testing.T) {
	h := newHarness(t)
	day := "2027-03-01"
	theirs, mine := opsync.DailyNoteID("them", day), opsync.DailyNoteID(h.uid, day)
	file := func(text string) string {
		return fmt.Sprintf(`{"format":"opentodo-export","version":1,"userId":"them",
		"notes":[{"id":%[1]q,"title":"Monday","day":%[2]q,"description":%[3]q},
		{"id":"n2","title":"Plan","description":"[Monday](?note=%[1]s)","notes_doc":"ydoc:v1:AAAA"}],
		"comments":[{"id":"c1","note_id":%[1]q,"author_id":"them","body":"Peas"}]}`, theirs, day, text)
	}
	if job := h.run(file("Theirs"), Options{}); job.Status != StatusDone || job.Totals.Refused != 0 {
		t.Fatalf("job %+v", job)
	}
	notes := map[string]opsync.Entity{}
	for _, n := range h.list("note", false) {
		notes[n.String("id")] = n
	}
	if len(notes) != 2 || notes[mine].String("day") != day {
		t.Fatalf("notes %v", notes)
	}
	// The link follows; the document that still holds the old one is dropped.
	if got := notes["n2"].String("description"); got != "[Monday](?note="+mine+")" || notes["n2"].String("notes_doc") != "" {
		t.Errorf("link %q, doc %q", got, notes["n2"].String("notes_doc"))
	}
	if c := h.list("comment", false); len(c) != 1 || c[0].String("note_id") != mine {
		t.Errorf("comments %v", c)
	}
	plan, err := h.svc.Preview(context.Background(), h.uid, []byte(file("Another text")), Options{Existing: "overwrite"})
	if err != nil {
		t.Fatal(err)
	}
	if want := "1 daily note not imported: you already have a note for that day"; !slices.Contains(plan.Notes, want) {
		t.Errorf("notes %v", plan.Notes)
	}
	h.run(file("Another text"), Options{Existing: "overwrite"})
	for _, n := range h.list("note", false) {
		if n.String("id") == mine && n.String("description") != "Theirs" {
			t.Errorf("your daily note was written over: %q", n.String("description"))
		}
	}
}

// A habit's day count needs its habit.
func TestHupoTallyWithoutHabit(t *testing.T) {
	h := newHarness(t)
	plan, err := h.svc.Preview(context.Background(), h.uid, []byte(`{"format":"opentodo-export","version":1,
		"habit_tallies":[{"id":"a1","series_id":"nope","date":"2027-03-01","device":"laptop","count":2}]}`), Options{})
	if err != nil {
		t.Fatal(err)
	}
	if errs := plan.Errors(); len(errs) != 1 || !strings.Contains(errs[0].Reason, "habit nope") {
		t.Errorf("errors %v", errs)
	}
}
