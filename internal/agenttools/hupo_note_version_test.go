package agenttools

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/OpenTodoApp/opentodo/internal/ids"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// Fork change hupo-note-writes: a rewrite of a task or project note checks the
// version that was read, and a line added to a project note replaces nothing.

func (f *fixture) bodyVersion(uid, entity, id string) string {
	f.t.Helper()
	infos, err := f.sync.BodyInfos(context.Background(), uid, entity, id)
	if err != nil {
		f.t.Fatal(err)
	}
	return infos[id].Version
}

// shownNote is a note as a person sees it: the text, then what waits to be merged.
func (f *fixture) shownNote(uid, entity, id string) string {
	f.t.Helper()
	infos, err := f.sync.BodyInfos(context.Background(), uid, entity, id)
	if err != nil {
		f.t.Fatal(err)
	}
	return opsync.PlainText(f.entity(uid, entity, id).String("description"), infos[id].Appends)
}

// rewriteArgs is the call that replaces the whole note of kind/id.
func rewriteArgs(kind, id, text string, version any) (string, map[string]any) {
	it := map[string]any{"id": id, "description": text}
	if version != nil {
		it["base_version"] = version
	}
	if kind == "task" {
		return "update_tasks", map[string]any{"updates": []any{it}}
	}
	return "update_project", it
}

func TestRewriteChecksTheVersionRead(t *testing.T) {
	for _, kind := range []string{"task", "project"} {
		t.Run(kind, func(t *testing.T) {
			f := newFixture(t)
			c := agent("u1")
			f.task("u1", "x", "Paint the fence", map[string]any{"description": "first"})
			f.put("u1", "project", "x", map[string]any{"name": "Fence", "position": 1, "created_at": 1, "description": "first"})
			read := func() string {
				return asJSON(t, f.mustCall(c, "get_note", map[string]any{"id": "x", "kind": kind}))["note"].(map[string]any)["body_version"].(string)
			}
			text := func() string { return f.entity("u1", kind, "x").String("description") }
			rewrite := func(s string, v any) error {
				name, a := rewriteArgs(kind, "x", s, v)
				_, err := f.call(c, name, a)
				return err
			}

			// Missing: refused, saying what to send.
			err := rewrite("assistant", nil)
			if toolCode(err) != "invalid_input" || !strings.Contains(err.Error(), "base_version") || !strings.Contains(err.Error(), "get_note (kind "+kind+")") {
				t.Fatalf("missing: %v", err)
			}
			// Old: a phone typed after the read. Refused in update_note's words.
			old := read()
			f.put("u1", kind, "x", map[string]any{"description": "typed on the phone"})
			err = rewrite("assistant", old)
			if toolCode(err) != "body_changed" || !strings.Contains(err.Error(), "Read it again with get_note (kind "+kind+") and retry with its body_version") {
				t.Fatalf("old: %v", err)
			}
			if d := err.(*ToolError).Data; d["id"] != "x" || d["kind"] != kind || d["current_version"] != read() {
				t.Fatalf("old: data %v", d)
			}
			if text() != "typed on the phone" {
				t.Fatalf("the phone's text was replaced: %q", text())
			}
			// Typed between the plan and the write: refused inside the transaction.
			name, a := rewriteArgs(kind, "x", "assistant", read())
			p, err := f.reg.Plan(context.Background(), c, name, raw(a), nil)
			if err != nil {
				t.Fatal(err)
			}
			f.put("u1", kind, "x", map[string]any{"description": "typed later"})
			if _, err := f.reg.Apply(context.Background(), c, p.Changes); toolCode(err) != "body_changed" || err.(*ToolError).Data["id"] != "x" {
				t.Fatalf("old at apply: %v", err)
			}
			if text() != "typed later" {
				t.Fatalf("the phone's text was replaced at apply: %q", text())
			}
			// Current: written.
			if err := rewrite("assistant", read()); err != nil {
				t.Fatalf("current: %v", err)
			}
			if text() != "assistant" {
				t.Fatalf("current: %q", text())
			}
			// The person's own write names no version and always goes through.
			f.later()
			f.put("u1", kind, "x", map[string]any{"description": "mine"})
			if text() != "mine" {
				t.Fatalf("own edit: %q", text())
			}
			// Text waiting to be merged counts as a change too.
			old = read()
			f.put("u1", kind, "x", map[string]any{"appends.a1": "more"})
			if err := rewrite("assistant", old); toolCode(err) != "body_changed" {
				t.Fatalf("after an append: %v", err)
			}
		})
	}
}

// One call that rewrites several notes checks each of them, and other fields
// need no version.
func TestRewriteOfSeveralTasks(t *testing.T) {
	f := newFixture(t)
	c := agent("u1")
	for _, id := range []string{"a", "b"} {
		f.task("u1", id, "Task "+id, map[string]any{"description": "first " + id})
	}
	va, vb := f.bodyVersion("u1", "task", "a"), f.bodyVersion("u1", "task", "b")
	updates := func() map[string]any {
		return map[string]any{"updates": []any{
			map[string]any{"id": "a", "description": "new a", "base_version": va},
			map[string]any{"id": "b", "description": "new b", "base_version": vb},
		}}
	}
	p, err := f.reg.Plan(context.Background(), c, "update_tasks", raw(updates()), nil)
	if err != nil {
		t.Fatal(err)
	}
	// The first one changes, the last one does not.
	f.put("u1", "task", "a", map[string]any{"description": "typed a"})
	if _, err := f.reg.Apply(context.Background(), c, p.Changes); toolCode(err) != "body_changed" || err.(*ToolError).Data["id"] != "a" {
		t.Fatalf("apply: %v", err)
	}
	if a, b := f.get("u1", "a").String("description"), f.get("u1", "b").String("description"); a != "typed a" || b != "first b" {
		t.Fatalf("a %q, b %q", a, b)
	}
	va = f.bodyVersion("u1", "task", "a")
	f.mustCall(c, "update_tasks", updates())
	if a, b := f.get("u1", "a").String("description"), f.get("u1", "b").String("description"); a != "new a" || b != "new b" {
		t.Fatalf("a %q, b %q", a, b)
	}
	f.mustCall(c, "update_tasks", map[string]any{"updates": []any{map[string]any{"id": "a", "title": "Renamed", "priority": 1}}})
	if _, err := f.call(c, "update_tasks", map[string]any{"updates": []any{map[string]any{"id": "a", "title": "x", "base_version": va}}}); !isArgErr(err) {
		t.Fatalf("base_version alone: %v", err)
	}
}

// get_task gives the version itself, and a task made earlier in the same turn
// has no version to read.
func TestRewriteVersionFromGetTask(t *testing.T) {
	f := newFixture(t)
	c := agent("u1")
	f.task("u1", "x", "Paint the fence", nil)
	v := asJSON(t, f.mustCall(c, "get_task", map[string]any{"id": "x"}))["task"].(map[string]any)["body_version"]
	if v != "0" {
		t.Fatalf("version of an empty note = %v", v)
	}
	name, a := rewriteArgs("task", "x", "Two coats", v)
	f.mustCall(c, name, a)
	overlay := ChangeSet{{Entity: "task", EntityID: "new", Create: true, Patch: opsync.Entity{"title": raw("New")}}}
	name, a = rewriteArgs("task", "new", "Details", nil)
	if _, err := f.reg.Plan(context.Background(), c, name, raw(a), overlay); err != nil {
		t.Fatalf("a task of this turn: %v", err)
	}
}

// A line added to a project note keeps what is typed, whichever comes first,
// also when the phone was offline and sends its older text last.
func TestProjectAppendKeepsTyping(t *testing.T) {
	line := map[string]any{"id": "p", "append_description": "added line", "append_id": "a1"}
	for _, order := range []string{"typed first", "added first", "typed offline, sent last"} {
		t.Run(order, func(t *testing.T) {
			f := newFixture(t)
			c := agent("u1")
			f.put("u1", "project", "p", map[string]any{"name": "Fence", "position": 1, "created_at": 1, "description": "first"})
			typed := func() { f.put("u1", "project", "p", map[string]any{"description": "first, typed"}) }
			switch order {
			case "typed first":
				typed()
				f.mustCall(c, "update_project", line)
			case "added first":
				f.mustCall(c, "update_project", line)
				f.later()
				typed()
			default:
				f.mustCall(c, "update_project", line) // f.ts is a minute behind: the phone's clock at typing
				typed()
			}
			if got := f.shownNote("u1", "project", "p"); got != "first, typed\n\nadded line" {
				t.Fatalf("note = %q", got)
			}
			var n int
			_ = f.sync.DB().QueryRow(`SELECT COUNT(*) FROM ops WHERE device = ? AND field != 'appends.a1'`, c.Device()).Scan(&n)
			if n != 0 {
				t.Fatal("the append wrote another field")
			}
			// Assistants read the line before any device merged it.
			ps := asJSON(t, f.mustCall(c, "list_projects", nil))["projects"].([]any)
			if got := ps[0].(map[string]any)["untrusted_text"].(map[string]any)["description"]; got != "first, typed\n\nadded line" {
				t.Fatalf("list_projects = %q", got)
			}
			if _, err := f.call(c, "update_project", line); toolCode(err) != opsync.ReasonAppendTaken {
				t.Fatalf("the same append_id again: %v", err)
			}
		})
	}
}

// addLine appends to the note of kind/id as an assistant does.
func (f *fixture) addLine(c Caller, kind, id, text, appendID string) error {
	name, a := "update_project", map[string]any{"id": id, "append_description": text, "append_id": appendID}
	if kind != "project" {
		key := map[string]string{"task": "task_id", "note": "note_id"}[kind]
		name, a = "append_to_note", map[string]any{key: id, "text": text, "append_id": appendID}
	}
	_, err := f.call(c, name, a)
	return err
}

// readNote is get_note: the version and the waiting lines' text.
func (f *fixture) readNote(c Caller, kind, id string) (version string, waiting []string) {
	f.t.Helper()
	n := asJSON(f.t, f.mustCall(c, "get_note", map[string]any{"id": id, "kind": kind}))["note"].(map[string]any)
	for _, a := range n["untrusted_text"].(map[string]any)["appended"].([]any) {
		waiting = append(waiting, a.(map[string]any)["text"].(string))
	}
	return n["body_version"].(string), waiting
}

// rewrite replaces the whole note of kind/id.
func (f *fixture) rewrite(c Caller, kind, id, text, version string) error {
	name, a := rewriteArgs(kind, id, text, version)
	if kind == "note" {
		name = "update_note"
	}
	_, err := f.call(c, name, a)
	return err
}

func (f *fixture) noteWith(kind, id, text string) {
	f.t.Helper()
	switch kind {
	case "task":
		f.task("u1", id, "Fence", map[string]any{"description": text})
	case "project":
		f.put("u1", "project", id, map[string]any{"name": "Fence", "position": 1, "created_at": 1, "description": text})
	default:
		f.put("u1", "note", id, map[string]any{"title": "Fence", "position": 1, "created_at": 1, "description": text})
	}
}

// A rewrite takes the place of the lines no device has merged yet: the note
// reads as written, with no line twice and none back.
func TestRewriteReplacesWaitingLines(t *testing.T) {
	for _, kind := range []string{"task", "project", "note"} {
		t.Run(kind, func(t *testing.T) {
			f := newFixture(t)
			c := agent("u1")
			f.noteWith(kind, "x", "first")
			for i, line := range []string{"keep me", "remove me"} {
				if err := f.addLine(c, kind, "x", line, fmt.Sprintf("a%d", i)); err != nil {
					t.Fatal(err)
				}
			}
			version, waiting := f.readNote(c, kind, "x")
			if strings.Join(waiting, ",") != "keep me,remove me" {
				t.Fatalf("waiting = %v", waiting)
			}
			if err := f.rewrite(c, kind, "x", "first\n\nkeep me", version); err != nil {
				t.Fatal(err)
			}
			if got := f.shownNote("u1", kind, "x"); got != "first\n\nkeep me" {
				t.Fatalf("note = %q", got)
			}
			if _, waiting := f.readNote(c, kind, "x"); len(waiting) != 0 {
				t.Fatalf("still waiting: %v", waiting)
			}
			// A late retry of the append does not bring the line back.
			if err := f.addLine(c, kind, "x", "remove me", "a1"); toolCode(err) != opsync.ReasonAppendTaken {
				t.Fatalf("retry: %v", err)
			}
		})
	}
}

// A line can reach the server with an earlier time than the text already there
// (a device whose clock is behind, or one that was offline). The writer has not
// read it, so the rewrite is refused and the line stays.
func TestRewriteKeepsALineItDidNotRead(t *testing.T) {
	for _, kind := range []string{"task", "project", "note"} {
		for _, when := range []string{"before the plan", "between plan and write"} {
			t.Run(kind+" "+when, func(t *testing.T) {
				f := newFixture(t)
				c := agent("u1")
				f.noteWith(kind, "x", "first")
				version, _ := f.readNote(c, kind, "x")
				arrive := func() {
					op := opsync.Op{ID: ids.New(), Entity: kind, EntityID: "x", Field: "appends.late", Value: raw("from the phone"), TS: 1000, Device: "phone"}
					if _, err := f.sync.ApplyStrict(context.Background(), "u1", []opsync.Op{op}); err != nil {
						t.Fatal(err)
					}
				}
				var err error
				if when == "before the plan" {
					arrive()
					err = f.rewrite(c, kind, "x", "assistant", version)
				} else {
					name, a := rewriteArgs(kind, "x", "assistant", version)
					if kind == "note" {
						name = "update_note"
					}
					p, planErr := f.reg.Plan(context.Background(), c, name, raw(a), nil)
					if planErr != nil {
						t.Fatal(planErr)
					}
					arrive()
					_, err = f.reg.Apply(context.Background(), c, p.Changes)
				}
				if toolCode(err) != "body_changed" {
					t.Fatalf("err = %v", err)
				}
				if got := f.shownNote("u1", kind, "x"); got != "first\n\nfrom the phone" {
					t.Fatalf("note = %q", got)
				}
				// Read again, now with the line, and the rewrite goes through.
				version, _ = f.readNote(c, kind, "x")
				if err := f.rewrite(c, kind, "x", "assistant", version); err != nil {
					t.Fatal(err)
				}
				if got := f.shownNote("u1", kind, "x"); got != "assistant" {
					t.Fatalf("after: %q", got)
				}
			})
		}
	}
}

// get_task's version covers the waiting lines, so it shows their text.
func TestGetTaskShowsWaitingLines(t *testing.T) {
	f := newFixture(t)
	c := agent("u1")
	f.noteWith("task", "x", "first")
	read := func() (map[string]any, []any) {
		task := asJSON(t, f.mustCall(c, "get_task", map[string]any{"id": "x"}))["task"].(map[string]any)
		list, _ := task["untrusted_text"].(map[string]any)["appended"].([]any)
		return task, list
	}
	if _, list := read(); list != nil {
		t.Fatalf("appended without a waiting line: %v", list)
	}
	if err := f.addLine(c, "task", "x", "added", "a1"); err != nil {
		t.Fatal(err)
	}
	task, list := read()
	if len(list) != 1 || list[0].(map[string]any)["text"] != "added" || list[0].(map[string]any)["id"] != "a1" {
		t.Fatalf("appended = %v", list)
	}
	if got := task["untrusted_text"].(map[string]any)["description"]; got != "first" {
		t.Fatalf("description = %q", got)
	}
	if err := f.rewrite(c, "task", "x", "tidied", task["body_version"].(string)); err != nil {
		t.Fatal(err)
	}
	if got := f.shownNote("u1", "task", "x"); got != "tidied" {
		t.Fatalf("note = %q", got)
	}
}

// A call of more than one batch: the lines a rewrite clears in the first batch
// must not take the place of the ops of the next one, which shares its array.
func TestRewriteAcrossBatchesStoresEveryOp(t *testing.T) {
	f := newFixture(t)
	c := agent("u1")
	const tasks = 400 // three fields each: more than one batch
	id := func(i int) string { return fmt.Sprintf("t%03d", i) }
	for i := range tasks {
		f.task("u1", id(i), "Task", map[string]any{"description": "first"})
	}
	for _, a := range []string{"a1", "a2"} {
		if err := f.addLine(c, "task", id(0), "line "+a, a); err != nil {
			t.Fatal(err)
		}
	}
	ctx := opsync.WithBodyVersion(context.Background(), "task", id(0), f.bodyVersion("u1", "task", id(0)))
	var ops []opsync.Op
	ts := f.reg.opTS()
	for i := range tasks {
		for field, v := range map[string]any{"title": "New " + id(i), "description": "text " + id(i), "priority": 2} {
			ops = append(ops, opsync.Op{ID: ids.New(), Entity: "task", EntityID: id(i), Field: field, Value: raw(v), TS: ts, Device: c.Device()})
		}
	}
	if len(ops) <= opsync.MaxOpsPerRequest {
		t.Fatalf("one batch only: %d ops", len(ops))
	}
	if _, err := f.reg.applyOps(ctx, "u1", ops); err != nil {
		t.Fatal(err)
	}
	for i := range tasks {
		got := f.entity("u1", "task", id(i))
		if got.String("title") != "New "+id(i) || got.String("description") != "text "+id(i) || string(got["priority"]) != "2" {
			t.Fatalf("task %s: %q, %q, priority %s", id(i), got.String("title"), got.String("description"), got["priority"])
		}
	}
	if got := f.shownNote("u1", "task", id(0)); got != "text "+id(0) {
		t.Fatalf("note = %q", got)
	}
}
