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
