package httpapi

import (
	"testing"
)

// Fork-only (Hupomnemata P7). The menu bar writes time entries with an
// Idempotency-Key: hupo-tl-<focusStartedAt>-<n> for a live segment and
// hupo-te-<kind>-<startedAt> for a drained ledger row. docs/api.md documents
// keys for tasks and labels only, so these tests pin what POST
// /api/v1/time-entries does with one today.

func hupoTask(t *testing.T, e *env, title string) string {
	t.Helper()
	resp, out := e.do("POST", "/api/v1/tasks", map[string]any{"title": title})
	e.mustStatus(resp, 201, out)
	return out["id"].(string)
}

func hupoRunning(t *testing.T, e *env) map[string]any {
	t.Helper()
	resp, out := e.do("GET", "/api/v1/time-entries/running", nil)
	e.mustStatus(resp, 200, out)
	entry, _ := out["entry"].(map[string]any)
	return entry
}

func hupoEntries(t *testing.T, e *env, task string) []any {
	t.Helper()
	resp, out := e.do("GET", "/api/v1/tasks/"+task+"/time-entries", nil)
	e.mustStatus(resp, 200, out)
	list, _ := out["entries"].([]any)
	return list
}

func hupoRunningCount(t *testing.T, e *env) int {
	t.Helper()
	resp, out := e.do("GET", "/api/v1/time-entries?running=true", nil)
	e.mustStatus(resp, 200, out)
	return len(out["entries"].([]any))
}

// 1. A keyed closed entry replays: same id, no new ops.
func TestHupoTimeEntryKeyedClosedReplays(t *testing.T) {
	e := ownerEnv(t)
	task := hupoTask(t, e, "Write")
	body := map[string]any{"taskId": task, "startedAt": 1765375200000, "endedAt": 1765376700000, "note": "pomodoro · completed"}
	resp, first := e.do("POST", "/api/v1/time-entries", body, keyHeader("hupo-te-focus-1765375200000")...)
	e.mustStatus(resp, 201, first)
	if resp.Header.Get(ReplayedHeader) != "" {
		t.Fatal("first create marked as replayed")
	}
	before := countOps(t, e)
	resp, second := e.do("POST", "/api/v1/time-entries", body, keyHeader("hupo-te-focus-1765375200000")...)
	e.mustStatus(resp, 200, second)
	if resp.Header.Get(ReplayedHeader) != "true" || second["id"] != first["id"] {
		t.Fatalf("replay: %v %v (%s)", first, second, resp.Header.Get(ReplayedHeader))
	}
	if after := countOps(t, e); after != before {
		t.Fatalf("a replay wrote ops: %d → %d", before, after)
	}
	if n := len(hupoEntries(t, e, task)); n != 1 {
		t.Fatalf("entries = %d", n)
	}
}

// 2. The same key with another body is not a 409: it replays the first entry
// unchanged. The drain must never rely on this.
func TestHupoTimeEntryKeyedDifferentBodyReplaysFirst(t *testing.T) {
	e := ownerEnv(t)
	task := hupoTask(t, e, "Write")
	resp, first := e.do("POST", "/api/v1/time-entries",
		map[string]any{"taskId": task, "startedAt": 1765375200000, "endedAt": 1765376700000, "note": "one"}, keyHeader("hupo-k")...)
	e.mustStatus(resp, 201, first)
	resp, second := e.do("POST", "/api/v1/time-entries",
		map[string]any{"taskId": task, "startedAt": 1765380000000, "endedAt": 1765381000000, "note": "two"}, keyHeader("hupo-k")...)
	e.mustStatus(resp, 200, second)
	if resp.Header.Get(ReplayedHeader) != "true" || second["id"] != first["id"] ||
		second["startedAt"] != first["startedAt"] || second["note"] != "one" {
		t.Fatalf("different body: %v", second)
	}
}

// 3. A keyed running start replays without closing and restarting.
func TestHupoTimeEntryKeyedRunningStartReplays(t *testing.T) {
	e := ownerEnv(t)
	task := hupoTask(t, e, "Write")
	resp, first := e.do("POST", "/api/v1/time-entries", map[string]any{"taskId": task}, keyHeader("hupo-tl-1765375200000-1")...)
	e.mustStatus(resp, 201, first)
	if v, ok := first["endedAt"]; !ok || v != nil {
		t.Fatalf("start endedAt = %v", first["endedAt"])
	}
	before := countOps(t, e)
	resp, second := e.do("POST", "/api/v1/time-entries", map[string]any{"taskId": task}, keyHeader("hupo-tl-1765375200000-1")...)
	e.mustStatus(resp, 200, second)
	if resp.Header.Get(ReplayedHeader) != "true" || second["id"] != first["id"] || second["endedAt"] != nil ||
		second["startedAt"] != first["startedAt"] {
		t.Fatalf("running replay: %v", second)
	}
	if after := countOps(t, e); after != before {
		t.Fatalf("a running replay wrote ops: %d → %d", before, after)
	}
	if n := hupoRunningCount(t, e); n != 1 {
		t.Fatalf("running entries = %d", n)
	}
	if r := hupoRunning(t, e); r == nil || r["id"] != first["id"] {
		t.Fatalf("running = %v", r)
	}
}

// 4. A keyed start closes another running entry at its start, as unkeyed.
func TestHupoTimeEntryKeyedStartClosesOther(t *testing.T) {
	e := ownerEnv(t)
	task, other := hupoTask(t, e, "Write"), hupoTask(t, e, "Read")
	resp, elsewhere := e.do("POST", "/api/v1/time-entries", map[string]any{"taskId": other})
	e.mustStatus(resp, 201, elsewhere)
	resp, seg := e.do("POST", "/api/v1/time-entries", map[string]any{"taskId": task}, keyHeader("hupo-tl-1765375200000-1")...)
	e.mustStatus(resp, 201, seg)
	list := hupoEntries(t, e, other)
	if len(list) != 1 {
		t.Fatalf("other entries = %v", list)
	}
	closed := list[0].(map[string]any)
	if closed["endedAt"] == nil || closed["endedAt"] != seg["startedAt"] {
		t.Fatalf("other closed at %v, segment started %v", closed["endedAt"], seg["startedAt"])
	}
	if r := hupoRunning(t, e); r == nil || r["id"] != seg["id"] {
		t.Fatalf("running = %v", r)
	}
}

// 5. PATCH endedAt closes a running entry; /running then answers null.
func TestHupoTimeEntryPatchCloses(t *testing.T) {
	e := ownerEnv(t)
	task := hupoTask(t, e, "Write")
	resp, seg := e.do("POST", "/api/v1/time-entries", map[string]any{"taskId": task}, keyHeader("hupo-tl-1765375200000-1")...)
	e.mustStatus(resp, 201, seg)
	end := int64(seg["startedAt"].(float64)) + 1000
	resp, out := e.do("PATCH", "/api/v1/time-entries/"+seg["id"].(string), map[string]any{"endedAt": end})
	e.mustStatus(resp, 200, out)
	if out["endedAt"] != float64(end) {
		t.Fatalf("patched = %v", out)
	}
	if r := hupoRunning(t, e); r != nil {
		t.Fatalf("running after close = %v", r)
	}
}

// 6. After DELETE the key replays the tombstone: 200, the same id, no new
// entry. The answer carries no deletedAt (the entry JSON has no such field),
// and the deleted entry is absent from the task's list.
func TestHupoTimeEntryKeyedTombstoneReplays(t *testing.T) {
	e := ownerEnv(t)
	task := hupoTask(t, e, "Write")
	body := map[string]any{"taskId": task, "startedAt": 1765375200000, "endedAt": 1765376700000}
	resp, first := e.do("POST", "/api/v1/time-entries", body, keyHeader("hupo-te-focus-1765375200000")...)
	e.mustStatus(resp, 201, first)
	resp, out := e.do("DELETE", "/api/v1/time-entries/"+first["id"].(string), nil)
	e.mustStatus(resp, 204, out)
	before := countOps(t, e)
	resp, gone := e.do("POST", "/api/v1/time-entries", body, keyHeader("hupo-te-focus-1765375200000")...)
	e.mustStatus(resp, 200, gone)
	if resp.Header.Get(ReplayedHeader) != "true" || gone["id"] != first["id"] {
		t.Fatalf("tombstone replay: %v", gone)
	}
	if _, has := gone["deletedAt"]; has {
		t.Fatalf("entry JSON now carries deletedAt: %v", gone)
	}
	if _, has := gone["deleted_at"]; has {
		t.Fatalf("entry JSON now carries deleted_at: %v", gone)
	}
	if countOps(t, e) != before || len(hupoEntries(t, e, task)) != 0 {
		t.Fatal("a tombstone replay created an entry")
	}
}

// 7. Two keys, the same body: two entries.
func TestHupoTimeEntryTwoKeysTwoEntries(t *testing.T) {
	e := ownerEnv(t)
	task := hupoTask(t, e, "Write")
	body := map[string]any{"taskId": task, "startedAt": 1765375200000, "endedAt": 1765376700000}
	resp, a := e.do("POST", "/api/v1/time-entries", body, keyHeader("hupo-a")...)
	e.mustStatus(resp, 201, a)
	resp, b := e.do("POST", "/api/v1/time-entries", body, keyHeader("hupo-b")...)
	e.mustStatus(resp, 201, b)
	if a["id"] == b["id"] || len(hupoEntries(t, e, task)) != 2 {
		t.Fatalf("two keys: %v %v", a["id"], b["id"])
	}
}

// 8. One key on tasks and on time entries names two entities.
func TestHupoTimeEntryKeySharedWithTasks(t *testing.T) {
	e := ownerEnv(t)
	resp, task := e.do("POST", "/api/v1/tasks", map[string]any{"title": "Write"}, keyHeader("hupo-same")...)
	e.mustStatus(resp, 201, task)
	resp, entry := e.do("POST", "/api/v1/time-entries",
		map[string]any{"taskId": task["id"], "startedAt": 1765375200000, "endedAt": 1765376700000}, keyHeader("hupo-same")...)
	e.mustStatus(resp, 201, entry)
	if entry["id"] == task["id"] {
		t.Fatal("tasks and time entries share keyed ids")
	}
}

// The menu bar's host tasks rely on what a keyed task create replays after
// the task was deleted (HUPOMNEMATA.md, Decisions (P7)).
func TestHupoTaskKeyedTombstoneReplay(t *testing.T) {
	e := ownerEnv(t)
	body := map[string]any{"title": "Focus (no task)", "start": "someday"}
	resp, first := e.do("POST", "/api/v1/tasks", body, keyHeader("hupo-host-focus")...)
	e.mustStatus(resp, 201, first)
	resp, out := e.do("DELETE", "/api/v1/tasks/"+first["id"].(string), nil)
	e.mustStatus(resp, 204, out)
	resp, again := e.do("POST", "/api/v1/tasks", body, keyHeader("hupo-host-focus")...)
	e.mustStatus(resp, 200, again)
	if resp.Header.Get(ReplayedHeader) != "true" || again["id"] != first["id"] {
		t.Fatalf("tombstone replay made a new task: %v", again)
	}
	// Unlike a time entry's, the task replay says it is deleted.
	if d, _ := again["deleted_at"].(float64); d == 0 {
		t.Fatalf("task replay has no deleted_at: %v", again)
	}
	resp, got := e.do("GET", "/api/v1/tasks/"+first["id"].(string), nil)
	e.mustStatus(resp, 404, got)
}
