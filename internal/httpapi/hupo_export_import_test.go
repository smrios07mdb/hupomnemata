// Hupomnemata only (change hupo-import-everything): every kind the export
// writes comes back through the import, or is named as left out.

package httpapi

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/OpenTodoApp/opentodo/internal/habits"
	"github.com/OpenTodoApp/opentodo/internal/ids"
	"github.com/OpenTodoApp/opentodo/internal/persons"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// Keys of the export document that describe the file, not the account.
var hupoExportMeta = []string{"format", "version", "exportedAt", "userId"}

// What an import does not bring back: the export key, or "" for a part of a
// kind, with the words docs/import.md names it by under "Left out". A new
// export key is either restored or added here and there.
var hupoLeftOut = []struct{ key, words string }{
	{"encryption", "encryption key record"},
	{"", "other people's comments"},
	{"", "another person's daily note"},
	{"", "daily note for a day where you already have one"},
	{"", "other accounts' time entries"},
	{"", "members and groups"},
	{"", "removed file"},
	{"", "public link"},
	{"", "logo picture"},
	{"", "profile picture"},
}

type hupoSeed struct {
	e   *env
	ops []map[string]any
}

// put queues one row, a field an op.
func (s *hupoSeed) put(entity, id string, fields map[string]any) string {
	ts := deviceNow()
	for f, v := range fields {
		s.ops = append(s.ops, map[string]any{"id": ids.New(), "entity": entity, "entityId": id, "field": f, "value": v, "ts": ts, "device": "laptop"})
	}
	return id
}

func (s *hupoSeed) send() {
	s.e.t.Helper()
	out := syncOnce(s.e, "laptop", 0, s.ops)
	if rej, _ := out["rejected"].([]any); len(rej) > 0 {
		s.e.t.Fatalf("seed rejected: %v", rej)
	}
	s.ops = nil
}

func hupoRegister(e *env, email string) string {
	e.t.Helper()
	resp, out := e.do("POST", "/api/v1/auth/register", map[string]string{"email": email, "password": "correct horse battery"})
	e.mustStatus(resp, 201, out)
	return out["user"].(map[string]any)["id"].(string)
}

// hupoSeedEverything makes at least one made-up row of every collection.
func hupoSeedEverything(e *env, uid string) {
	t := e.t
	t.Helper()
	resp, out := e.do("POST", "/api/v1/workspaces", map[string]any{"name": "Allotment"})
	e.mustStatus(resp, 201, out)
	theme, err := os.ReadFile("../themes/testdata/valid/seeds-only-dark.json")
	if err != nil {
		t.Fatal(err)
	}
	const now = 1_760_000_000_000
	day := "2027-03-01"
	s := &hupoSeed{e: e}
	row := func(entity, id string, fields map[string]any) string {
		if _, has := fields["created_at"]; !has && entity != "resurface" && entity != "review" && entity != "project_prefs" && entity != "user_prefs" {
			fields["created_at"] = now
		}
		return s.put(entity, id, fields)
	}
	label := row("label", "lab1", map[string]any{"name": "errand"})
	project := row("project", "pro1", map[string]any{"name": "Garden"})
	section := row("section", "sec1", map[string]any{"name": "Beds", "project_id": project})
	field := row("field", "fie1", map[string]any{"name": "Bed", "project_id": project, "type": "text"})
	task := row("task", "tas1", map[string]any{"title": "Buy seeds", "project_id": project, "section_id": section, "labels": []string{label}, "fields." + field: "north"})
	habit := row("task", "hab1", map[string]any{"title": "Drink water", "habit": true, "habit_amount": 8, "habit_step": 1, "habit_unit": "glass",
		"recurrence": "every day", "due": map[string]any{"date": day}})
	row("habit_tally", habits.TallyID(habit, day, "laptop"), map[string]any{"series_id": habit, "date": day, "device": "laptop", "count": 3, "deleted_at": nil})
	row("reminder", "rem1", map[string]any{"task_id": task, "kind": "absolute", "fire_at": 1_893_456_000_000})
	view := row("view", "vie1", map[string]any{"name": "Today", "query": "today"})
	row("rule", "rul1", map[string]any{"name": "Tidy up", "enabled": false})
	row("frame", "fra1", map[string]any{"title": "Deep work", "weekdays": "1,2,3", "start": "09:00", "end": "11:00", "source": "project:" + project})
	row("frame", "fra2", map[string]any{"title": "Reading", "weekdays": "4", "source": "view:" + view})
	row("slot", "slo1", map[string]any{"title": "Admin", "date": day, "start": "16:00", "minutes": 45, "task_ids": []string{task}})
	note := row("note", "not1", map[string]any{"title": "Soil", "project_id": project, "description": "Loam in the north bed."})
	// A daily note, whose id is the account's and the day's, and what points at it.
	daily := s.put("note", opsync.DailyNoteID(uid, day), map[string]any{"title": "Monday 1 March", "day": day, "description": "Sowed peas.", "notes_doc": "ydoc:v1:AAAA", "created_at": now})
	row("resurface", daily, map[string]any{"next_day": "2027-04-02", "step": 1, "seen_day": day})
	row("comment", "com4", map[string]any{"note_id": daily, "author_id": uid, "body": "Two rows", "parent_id": nil})
	row("task", "tas2", map[string]any{"title": "Water the peas", "description": "See [Monday](?note=" + daily + ")."})
	row("objective", "obj1", map[string]any{"title": "Grow tomatoes", "period": "2027-Q1"})
	goal := row("goal", "goa1", map[string]any{"title": "Eat from the garden", "start_date": "2027-01-01", "target_date": "2027-09-01",
		"metric_kind": "number", "metric_start": 0, "metric_target": 40, "metric_unit": "kg", "metric_direction": "increase"})
	row("goal", "goa2", map[string]any{"title": "Start seedlings", "parent_id": goal, "counts_towards_parent": true, "weight": 2})
	row("goal_link", "lin1", map[string]any{"goal_id": goal, "target_kind": "habit", "target_id": habit, "weight": 3})
	row("goal_link", "lin2", map[string]any{"goal_id": goal, "target_kind": "project", "target_id": project})
	row("goal_metric_entry", "val1", map[string]any{"goal_id": goal, "date": day, "value": 2.5, "note": "first lettuce"})
	row("theme", "the1", map[string]any{"doc": json.RawMessage(theme)})
	// People (OpenTodo 1.27): two made-up people, their circle and what hangs on them.
	circle := row("circle", "cir1", map[string]any{"name": "Neighbours"})
	person := row("person", "per1", map[string]any{"name": "Sam Sample", "circle_ids": []string{circle}})
	other := row("person", "per2", map[string]any{"name": "Robin Sample"})
	row("person_link", "pel1", map[string]any{"person_id": person, "task_id": task, "role": "about"})
	row("person_tie", persons.TieID(person, other), map[string]any{"person_id": person, "other_id": other, "kind": "friend"})
	row("person_touch", "tou1", map[string]any{"person_id": person, "on": day, "how": "call", "what": "Seed swap"})
	row("place", "pla1", map[string]any{"name": "Nursery", "address": "1 Sample Road"})
	row("memory", "mem1", map[string]any{"text": "Waters in the morning"})
	row("resurface", note, map[string]any{"next_day": "2027-04-01", "step": 2, "seen_day": day})
	row("review", "me", map[string]any{"completed_at": now})
	row("user_prefs", "me", map[string]any{"time_format": "24h"})
	row("project_prefs", project, map[string]any{"feed_seen_at": now})
	row("time_entry", "tim1", map[string]any{"task_id": task, "user_id": uid, "started_at": now, "ended_at": now + 60_000, "note": "sorting"})
	row("block_group", "blo1", map[string]any{"name": "Feeds", "domains": []string{"example.com"}, "enabled": true,
		"block_in_focus": false, "block_on_schedule": false, "daily_limit_on": false, "daily_limit_minutes": 30,
		"schedule_days": "1,2,3,4,5", "schedule_from": "09:00", "schedule_to": "17:00"})
	row("form", "for1", map[string]any{"project_id": project, "name": "Ask the gardener", "confirmation": "Thank you",
		"fields": []map[string]any{{"key": "what", "target": "title", "label": "What", "required": true}}})
	comment := row("comment", "com1", map[string]any{"task_id": task, "author_id": uid, "body": "Get basil too", "parent_id": nil})
	passage := row("comment", "com2", map[string]any{"note_id": note, "author_id": uid, "body": "Check the pH", "parent_id": nil,
		"anchor": `{"quote":"Loam","before":"","after":" in"}`})
	row("comment", "com3", map[string]any{"note_id": note, "author_id": uid, "body": "Done", "parent_id": passage, "resolved_at": nil})
	row("attachment", "lnk1", map[string]any{"task_id": task, "author_id": uid, "comment_id": comment, "name": "Catalogue",
		"mime": "text/uri-list", "url": "https://example.com/seeds", "size": 0, "sha256": ""})
	s.send()

	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{9}, 64)...)
	upload := func(id string) {
		if resp, body := e.raw("PUT", "/api/v1/attachments/"+id+"/content", png); resp.StatusCode != 204 {
			t.Fatalf("upload %s: %d %s", id, resp.StatusCode, body)
		}
	}
	queueRow(e, "laptop", "fil1", task, uid, "plan.png", "image/png", png)
	upload("fil1")
	noteRow(e, "fil2", note, uid, "", png)
	upload("fil2")
	noteRow(e, "fil5", opsync.DailyNoteID(uid, "2027-03-01"), uid, "", png)
	upload("fil5")
	// A moved note: the copy shares the original's file and was written without
	// the server's uploaded_at; the original and its row are in the Trash.
	s.put("note", "not2", map[string]any{"title": "Seeds", "created_at": now})
	s.put("note", "not3", map[string]any{"title": "Seeds", "project_id": project, "created_at": now})
	s.send()
	noteRow(e, "fil3", "not2", uid, "", png)
	upload("fil3")
	noteRow(e, "fil4", "not3", uid, "fil3", png)
	s.put("attachment", "fil3", map[string]any{"deleted_at": now})
	s.put("note", "not2", map[string]any{"deleted_at": now})
	s.send()
}

func hupoExportZip(e *env) (data []byte, files map[string][]byte) {
	e.t.Helper()
	resp, data := e.raw("GET", "/api/v1/export?format=zip", nil)
	if resp.StatusCode != 200 {
		e.t.Fatalf("zip export: %d", resp.StatusCode)
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		e.t.Fatal(err)
	}
	files = map[string][]byte{}
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			e.t.Fatal(err)
		}
		files[f.Name], _ = io.ReadAll(rc)
		rc.Close()
	}
	return data, files
}

// hupoRows is a collection by id.
func hupoRows(doc map[string]any, key string) map[string]map[string]any {
	out := map[string]map[string]any{}
	list, _ := doc[key].([]any)
	for _, r := range list {
		m := r.(map[string]any)
		out[m["id"].(string)] = m
	}
	return out
}

func TestHupoEveryExportedKindComesBack(t *testing.T) {
	a := newEnv(t, false)
	uidA := hupoRegister(a, "a@example.com")
	hupoSeedEverything(a, uidA)
	zipped, filesA := hupoExportZip(a)
	// The moved note's file is in the ZIP under the copy's row.
	if len(filesA["attachments/fil4/photo.png"]) == 0 {
		names := []string{}
		for n := range filesA {
			names = append(names, n)
		}
		t.Errorf("the ZIP lacks the moved note's file: %v", names)
	}

	b := newEnv(t, false)
	uidB := hupoRegister(b, "b@example.com")
	job := b.importAndWait("opentodo-export.zip", zipped, nil)
	if job["status"] != "done" {
		t.Fatalf("import: %v", job)
	}
	// B holds A's rows under its own account.
	docA := exportEntities(a)
	// The daily note takes B's id for its day.
	raw, _ := json.Marshal(docA)
	raw = bytes.ReplaceAll(raw, []byte(opsync.DailyNoteID(uidA, "2027-03-01")), []byte(opsync.DailyNoteID(uidB, "2027-03-01")))
	docA = map[string]any{}
	if err := json.Unmarshal(bytes.ReplaceAll(raw, []byte(uidA), []byte(uidB)), &docA); err != nil {
		t.Fatal(err)
	}
	docB := exportEntities(b)

	leftOut := func(key string) bool {
		return slices.ContainsFunc(hupoLeftOut, func(l struct{ key, words string }) bool { return l.key == key })
	}
	for key, value := range docA {
		if slices.Contains(hupoExportMeta, key) || leftOut(key) {
			continue
		}
		if key == "workspaces" {
			if names := hupoNames(docB, key); !slices.Equal(hupoNames(docA, key), names) {
				t.Errorf("workspaces: %v, want %v", names, hupoNames(docA, key))
			}
			continue
		}
		list, ok := value.([]any)
		if !ok || len(list) == 0 {
			t.Errorf("export key %q: add a made-up row to hupoSeedEverything, or name it as left out (hupoLeftOut and docs/import.md)", key)
			continue
		}
		got := hupoRows(docB, key)
		for id, want := range hupoRows(docA, key) {
			have := got[id]
			if key == "attachments" {
				if want["url"] == nil && want["deleted_at"] != nil {
					continue // a removed file is not in the ZIP
				}
				if have != nil && want["url"] == nil && have["uploaded_at"] == nil {
					t.Errorf("attachment %s came back without its file", id)
				}
				// The server says when it stored a file; a copy gets its own.
				for _, m := range []map[string]any{want, have} {
					delete(m, "uploaded_at")
					delete(m, "file_id")
				}
			}
			if !reflect.DeepEqual(want, have) {
				t.Errorf("%s %s:\nwant %v\ngot  %v", key, id, want, have)
			}
		}
	}
	_, filesB := hupoExportZip(b)
	for name, content := range filesA {
		if name != "export.json" && !bytes.Equal(filesB[name], content) {
			t.Errorf("file %s did not come back", name)
		}
	}

	// The same file again doubles nothing.
	again := b.importAndWait("opentodo-export.zip", zipped, nil)
	if again["status"] != "done" || again["totals"].(map[string]any)["written"] != float64(0) {
		t.Errorf("second import wrote: %v", again)
	}

	// An encrypted account's import creates every row without its text (the
	// device writes that afterwards): nothing is refused.
	c := newEnv(t, false)
	hupoRegister(c, "c@example.com")
	device := c.importAndWait("opentodo-export.zip", zipped, map[string]any{"format": "opentodo", "content": "device"})
	totals := device["totals"].(map[string]any)
	if device["status"] != "done" || totals["refused"] != nil || totals["error"] != float64(0) {
		t.Errorf("device-content import: %v", device)
	}

	// Undo takes the restored rows away again.
	resp, out := b.do("POST", "/api/v1/import/jobs/"+job["id"].(string)+"/undo", nil)
	b.mustStatus(resp, 200, out)
	undone := exportEntities(b)
	for _, key := range []string{"frames", "slots", "goals", "goal_links", "goal_metric_entries", "habit_tallies", "forms", "comments"} {
		for id, r := range hupoRows(undone, key) {
			if r["deleted_at"] == nil {
				t.Errorf("after undo %s %s is still there", key, id)
			}
		}
	}
}

func hupoNames(doc map[string]any, key string) []string {
	var out []string
	list, _ := doc[key].([]any)
	for _, r := range list {
		out = append(out, r.(map[string]any)["name"].(string))
	}
	slices.Sort(out)
	return out
}

func TestHupoImportDocsNameWhatIsLeftOut(t *testing.T) {
	raw, err := os.ReadFile("../../docs/import.md")
	if err != nil {
		t.Fatal(err)
	}
	_, section, ok := strings.Cut(string(raw), "\n#### Left out\n")
	if !ok {
		t.Fatal(`docs/import.md has no "#### Left out" section`)
	}
	section, _, _ = strings.Cut(section, "\n## ")
	section, _, _ = strings.Cut(section, "\n### ")
	for _, l := range hupoLeftOut {
		if !strings.Contains(strings.ToLower(section), strings.ToLower(l.words)) {
			t.Errorf("docs/import.md does not name %q under Left out", l.words)
		}
	}
}
