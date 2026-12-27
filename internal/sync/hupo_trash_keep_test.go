package sync

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
	"time"
)

// Cleaning up a trashed project never erases a task nobody deleted
// (openspec/specs/hupo-trash-keeps-tasks). Device A trashes, device B is the
// one that was offline.

// storedIn reads one stored value of a task ("gone" when the task has no rows).
func storedIn(t *testing.T, s *Service, scope, id, field string) string {
	t.Helper()
	if countRows(t, s, `SELECT COUNT(*) FROM scope_fields WHERE scope_id = ? AND entity = 'task' AND entity_id = ?`, scope, id) == 0 {
		return "gone"
	}
	var v string
	if err := s.db.QueryRow(`SELECT COALESCE((SELECT value FROM scope_fields WHERE scope_id = ? AND entity = 'task' AND entity_id = ? AND field = ?), 'null')`,
		scope, id, field).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func stored(t *testing.T, s *Service, id, field string) string {
	t.Helper()
	return storedIn(t, s, PersonalScope("u1"), id, field)
}

func expect(t *testing.T, s *Service, id, field, want string) {
	t.Helper()
	if got := stored(t, s, id, field); got != want {
		t.Errorf("%s.%s = %s, want %s", id, field, got, want)
	}
}

// taskOps are the ops that create a task in a project.
func taskOps(id, project string, ts int64, device string, more ...[2]string) []Op {
	ops := []Op{
		op(id+"-title", "task", id, "title", `"`+id+`"`, ts, device),
		op(id+"-project", "task", id, "project_id", project, ts, device),
	}
	for _, f := range more {
		ops = append(ops, op(id+"-"+f[0], "task", id, f[0], f[1], ts, device))
	}
	return ops
}

// recordOps are a past completion of the series on date, in project.
func recordOps(series, date, project string, ts int64, more ...[2]string) []Op {
	return taskOps(OccurrenceID(series, date), project, ts, "A", append([][2]string{
		{"series_id", `"` + series + `"`}, {"occurrence_date", `"` + date + `"`}, {"completed_at", "150"},
	}, more...)...)
}

func trashProject(id string, ts int64) Op {
	return op(id+"-trash", "project", id, "deleted_at", jsonNum(ts), ts, "A")
}

func TestPurgeKeepsTasksAddedAfterTheProjectWasTrashed(t *testing.T) {
	ctx := context.Background()
	for name, clean := range map[string]func(*Service) error{
		"by hand":     func(s *Service) error { _, err := s.Purge(ctx, "u1", "project", []string{"P"}); return err },
		"empty trash": func(s *Service) error { _, err := s.PurgeTrash(ctx, "u1"); return err },
		"retention": func(s *Service) error {
			s.now = func() time.Time { return time.UnixMilli(300).Add(31 * 24 * time.Hour) }
			_, err := s.RetentionPass(ctx, 30)
			return err
		},
	} {
		t.Run(name, func(t *testing.T) {
			s := newTestService(t)
			mustApply(t, s, "u1", op("p", "project", "P", "name", `"Garden"`, 100, "A"))
			mustApply(t, s, "u1", taskOps("Old", `"P"`, 100, "A")...)
			mustApply(t, s, "u1", taskOps("Binned", `"P"`, 100, "A", [2]string{"deleted_at", "150"})...)
			mustApply(t, s, "u1", op("s", "section", "S", "project_id", `"P"`, 100, "A"))
			// Written on B before the trashing, synced after it.
			mustApply(t, s, "u1", trashProject("P", 300))
			mustApply(t, s, "u1", taskOps("Offline", `"P"`, 200, "B", [2]string{"section_id", `"S"`})...)
			// Written after the trashing by a device that had not heard of it.
			mustApply(t, s, "u1", taskOps("Later", `"P"`, 400, "B", [2]string{"parent_id", `"Old"`})...)

			if err := clean(s); err != nil {
				t.Fatal(err)
			}
			for _, id := range []string{"Offline", "Later"} {
				expect(t, s, id, "title", `"`+id+`"`)
				expect(t, s, id, "project_id", "null")
			}
			expect(t, s, "Offline", "section_id", "null")
			expect(t, s, "Later", "parent_id", "null") // its parent was erased
			expect(t, s, "Old", "title", "gone")
			expect(t, s, "Binned", "title", "gone")
		})
	}
}

func TestPurgeKeepsTasksBothSidesSyncedLate(t *testing.T) {
	s := newTestService(t)
	mustApply(t, s, "u1", op("p", "project", "P", "name", `"Garden"`, 100, "A"))
	// B syncs first, although A trashed the project before B wrote the task.
	mustApply(t, s, "u1", taskOps("First", `"P"`, 400, "B")...)
	mustApply(t, s, "u1", trashProject("P", 300))
	if _, err := s.PurgeTrash(context.Background(), "u1"); err != nil {
		t.Fatal(err)
	}
	expect(t, s, "First", "project_id", "null")
}

func TestPurgeKeepsPastCompletionsOfARepeatingTaskThatLivesElsewhere(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	mustApply(t, s, "u1",
		op("p", "project", "P", "name", `"Old"`, 100, "A"),
		op("q", "project", "Q", "name", `"New"`, 100, "A"),
	)
	mustApply(t, s, "u1", taskOps("Water", `"Q"`, 100, "A", [2]string{"recurrence", `"every day"`}, [2]string{"section_id", `"S"`})...)
	mustApply(t, s, "u1", taskOps("Stays", `"P"`, 100, "A", [2]string{"recurrence", `"every day"`})...)
	done, skipped, binned, lost := OccurrenceID("Water", "2026-10-01"), OccurrenceID("Water", "2026-10-02"), OccurrenceID("Water", "2026-10-03"), OccurrenceID("Stays", "2026-10-01")
	mustApply(t, s, "u1", recordOps("Water", "2026-10-01", `"P"`, 100)...)
	mustApply(t, s, "u1", recordOps("Water", "2026-10-02", `"P"`, 100, [2]string{"skipped", "true"})...)
	mustApply(t, s, "u1", recordOps("Water", "2026-10-03", `"P"`, 100, [2]string{"deleted_at", "160"})...)
	mustApply(t, s, "u1", recordOps("Stays", "2026-10-01", `"P"`, 100)...)
	mustApply(t, s, "u1", op("c", "comment", "C", "task_id", `"`+done+`"`, 100, "A"), op("ca", "comment", "C", "author_id", `"u1"`, 100, "A"))
	mustApply(t, s, "u1", trashProject("P", 300))

	res, err := s.Purge(ctx, "u1", "project", []string{"P"})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{done, skipped} {
		expect(t, s, id, "project_id", `"Q"`)
		expect(t, s, id, "section_id", `"S"`)
		expect(t, s, id, "completed_at", "150")
	}
	expect(t, s, binned, "title", "gone")
	expect(t, s, lost, "title", "gone") // its repeating task was deleted with the project
	expect(t, s, "Stays", "title", "gone")
	if res.Comments != 0 {
		t.Errorf("purged comments = %d, want 0", res.Comments)
	}
}

func TestPurgeKeepsCompletionsFromBeforeASplit(t *testing.T) {
	s := newTestService(t)
	mustApply(t, s, "u1",
		op("p", "project", "P", "name", `"Old"`, 100, "A"),
		op("q", "project", "Q", "name", `"New"`, 100, "A"),
	)
	// "This and following" moved: the first piece ended in P, the next is in Q.
	mustApply(t, s, "u1", taskOps("First", `"P"`, 100, "A", [2]string{"recurrence", `"every day until 2026-10-04"`}, [2]string{"completed_at", "150"})...)
	next := PieceID("First", "2026-10-05")
	mustApply(t, s, "u1", taskOps(next, `"Q"`, 100, "A", [2]string{"recurrence", `"every day"`},
		[2]string{"split_from", `{"series":"First","date":"2026-10-05"}`})...)
	record := OccurrenceID("First", "2026-10-01")
	mustApply(t, s, "u1", recordOps("First", "2026-10-01", `"P"`, 100)...)
	mustApply(t, s, "u1", trashProject("P", 300))

	if _, err := s.PurgeTrash(context.Background(), "u1"); err != nil {
		t.Fatal(err)
	}
	expect(t, s, record, "project_id", `"Q"`)
	expect(t, s, "First", "project_id", `"Q"`)
}

// A completion moved on into a second trashed project is erased with its
// repeating task there: the server's own move is not a late arrival.
func TestPurgeErasesMovedCompletionWithItsRepeatingTask(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	mustApply(t, s, "u1",
		op("p", "project", "P", "name", `"Old"`, 100, "A"),
		op("q", "project", "Q", "name", `"New"`, 100, "A"),
	)
	mustApply(t, s, "u1", taskOps("Water", `"Q"`, 100, "A", [2]string{"recurrence", `"every day"`})...)
	record := OccurrenceID("Water", "2026-10-01")
	mustApply(t, s, "u1", recordOps("Water", "2026-10-01", `"P"`, 100)...)
	mustApply(t, s, "u1", trashProject("P", 300), trashProject("Q", 301))

	if _, err := s.Purge(ctx, "u1", "project", []string{"P"}); err != nil {
		t.Fatal(err)
	}
	expect(t, s, record, "project_id", `"Q"`)
	if _, err := s.Purge(ctx, "u1", "project", []string{"Q"}); err != nil {
		t.Fatal(err)
	}
	expect(t, s, record, "title", "gone")
}

func TestLateSyncAfterTheCleanUpGoesWhereTheTaskBelongs(t *testing.T) {
	s := newTestService(t)
	mustApply(t, s, "u1",
		op("p", "project", "P", "name", `"Old"`, 100, "A"),
		op("q", "project", "Q", "name", `"New"`, 100, "A"),
	)
	mustApply(t, s, "u1", taskOps("Water", `"Q"`, 100, "A", [2]string{"recurrence", `"every day"`})...)
	mustApply(t, s, "u1", taskOps("Old", `"P"`, 100, "A")...)
	mustApply(t, s, "u1", trashProject("P", 300))
	if _, err := s.PurgeTrash(context.Background(), "u1"); err != nil {
		t.Fatal(err)
	}

	// B comes back: a new task, a subtask of an erased one, a completion it made
	// before it heard of the move, and an edit of an erased task.
	record := OccurrenceID("Water", "2026-10-01")
	ops := taskOps("New", `"P"`, 200, "B")
	ops = append(ops, taskOps("Sub", `"P"`, 200, "B", [2]string{"parent_id", `"Old"`})...)
	ops = append(ops, recordOps("Water", "2026-10-01", `"P"`, 200)...)
	ops = append(ops, op("old-edit", "task", "Old", "title", `"Edited"`, 400, "B"))
	res := mustApply(t, s, "u1", ops...)

	expect(t, s, "New", "project_id", "null")
	expect(t, s, "Sub", "project_id", "null")
	expect(t, s, "Sub", "parent_id", "null")
	expect(t, s, record, "project_id", `"Q"`)
	expect(t, s, "Old", "title", "gone")
	// B's own pull brings the move.
	pull, err := s.PullAll(context.Background(), "u1", 0, "B", 0)
	if err != nil {
		t.Fatal(err)
	}
	var moved bool
	for _, o := range pull.Ops {
		moved = moved || o.EntityID == "New" && o.Field == "project_id" && string(o.Value) == "null"
	}
	if !moved || pull.Cursor < res.Seq {
		t.Fatalf("B's pull lacks the move: cursor %d, seq %d", pull.Cursor, res.Seq)
	}
}

func TestMovedTaskKeepsItsWorkspaceAndLaterEditsWin(t *testing.T) {
	s := newTestService(t)
	seedUsers(t, s, "u1")
	work, err := s.CreateWorkspace(context.Background(), "u1", WorkspaceInput{Name: new("Work")})
	if err != nil {
		t.Fatal(err)
	}
	mustApply(t, s, "u1",
		op("p", "project", "P", "name", `"Old"`, 100, "A"),
		op("pw", "project", "P", "workspace_id", `"`+work.ID+`"`, 100, "A"),
		op("r", "project", "R", "name", `"Elsewhere"`, 100, "A"),
	)
	mustApply(t, s, "u1", trashProject("P", 300))
	mustApply(t, s, "u1", taskOps("Offline", `"P"`, 200, "B")...)
	mustApply(t, s, "u1", op("plain", "project", "Home", "name", `"Home"`, 100, "A"), trashProject("Home", 300))
	mustApply(t, s, "u1", taskOps("Stale", `"Home"`, 200, "B", [2]string{"workspace_id", `"` + work.ID + `"`})...)
	if _, err := s.PurgeTrash(context.Background(), "u1"); err != nil {
		t.Fatal(err)
	}
	expect(t, s, "Offline", "workspace_id", `"`+work.ID+`"`)
	expect(t, s, "Stale", "workspace_id", "null") // its project was in the default one
	// B moved it on while it was still offline: B's move beats the clean-up's.
	mustApply(t, s, "u1", op("move", "task", "Offline", "project_id", `"R"`, 250, "B"))
	expect(t, s, "Offline", "project_id", `"R"`)
}

func TestPurgeCopiesAMembersLateTaskToTheOwnersInbox(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	seedUsers(t, s, "u1", "bob")
	mustApply(t, s, "u1", op("p", "project", "P", "name", `"Shared"`, 100, "A"))
	mustApply(t, s, "u1", taskOps("Old", `"P"`, 100, "A")...)
	if _, err := s.AddMember(ctx, "u1", "P", "bob", RoleEditor); err != nil {
		t.Fatal(err)
	}
	mustApply(t, s, "u1", trashProject("P", 300))
	mustApply(t, s, "bob", taskOps("Bobs", `"P"`, 200, "B")...)

	if _, err := s.PurgeTrash(ctx, "u1"); err != nil {
		t.Fatal(err)
	}
	tasks, err := s.List(ctx, "u1", "task", false)
	if err != nil {
		t.Fatal(err)
	}
	if len(tasks) != 1 || StringOf(tasks[0]["title"]) != "Bobs" || !IsNull(tasks[0]["project_id"]) {
		got, _ := json.Marshal(tasks)
		t.Fatalf("owner's tasks = %s, want a copy of Bobs in the Inbox", got)
	}
}

// trashUnseen applies the deletion of project P as a device that last synced at cursor.
func trashUnseen(t *testing.T, s *Service, cursor, ts int64, device string) {
	t.Helper()
	ops := []Op{op(device+"-trash"+string(jsonNum(ts)), "project", "P", "deleted_at", jsonNum(ts), ts, device)}
	if _, err := s.Apply(WithHupoCursor(context.Background(), cursor), "u1", ops); err != nil {
		t.Fatal(err)
	}
}

func cursorOf(t *testing.T, s *Service) int64 {
	t.Helper()
	c, err := s.Cursor(context.Background(), "u1")
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestPurgeKeepsTasksTheTrashingDeviceNeverReceived(t *testing.T) {
	ctx := context.Background()
	setup := func(t *testing.T) (*Service, int64) {
		s := newTestService(t)
		mustApply(t, s, "u1", op("p", "project", "P", "name", `"Garden"`, 100, "A"))
		mustApply(t, s, "u1", taskOps("Old", `"P"`, 100, "A")...)
		cursor := cursorOf(t, s) // the phone syncs, then goes offline
		mustApply(t, s, "u1", taskOps("Own", `"P"`, 150, "Phone")...)
		mustApply(t, s, "u1", taskOps("Laptop", `"P"`, 200, "A")...)
		return s, cursor
	}
	t.Run("offline device trashes", func(t *testing.T) {
		s, cursor := setup(t)
		trashUnseen(t, s, cursor, 300, "Phone")
		trashUnseen(t, s, cursor, 300, "Phone") // a retried request marks nothing twice
		if n := countRows(t, s, `SELECT COUNT(*) FROM ops WHERE device = ?`, hupoUnseenDevice); n != 1 {
			t.Errorf("marks = %d, want 1", n)
		}
		if _, err := s.PurgeTrash(ctx, "u1"); err != nil {
			t.Fatal(err)
		}
		expect(t, s, "Laptop", "project_id", "null")
		expect(t, s, "Old", "title", "gone") // the phone had it
		expect(t, s, "Own", "title", "gone") // and wrote this one
	})
	t.Run("restored and trashed again", func(t *testing.T) {
		s, cursor := setup(t)
		trashUnseen(t, s, cursor, 300, "Phone")
		mustApply(t, s, "u1", op("restore", "project", "P", "deleted_at", "null", 400, "Phone"))
		trashUnseen(t, s, cursorOf(t, s), 500, "Phone")
		if _, err := s.PurgeTrash(ctx, "u1"); err != nil {
			t.Fatal(err)
		}
		expect(t, s, "Laptop", "title", "gone")
	})
}

// movedOps are the batch a device writes to move a repeating task into another
// sharing scope: a copy with the original's created_at, and its tombstone.
func movedOps(series, copy, project string, ts int64) []Op {
	ops := taskOps(copy, project, ts, "A", [2]string{"recurrence", `"every day"`}, [2]string{"created_at", "90"})
	return append(ops, op(copy+"-moved", "task", series, "deleted_at", jsonNum(ts), ts, "A"))
}

// sharedGarden is a private project P and a project Q shared with bob.
func sharedGarden(t *testing.T) *Service {
	t.Helper()
	s := newTestService(t)
	seedUsers(t, s, "u1", "bob")
	mustApply(t, s, "u1",
		op("p", "project", "P", "name", `"Old"`, 100, "A"),
		op("q", "project", "Q", "name", `"Shared"`, 100, "A"),
	)
	if _, err := s.AddMember(context.Background(), "u1", "Q", "bob", RoleEditor); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestPurgeKeepsPastCompletionsOfATaskMovedToASharedProject(t *testing.T) {
	ctx := context.Background()
	record := OccurrenceID("Water", "2026-10-01")
	trashP := func(t *testing.T, s *Service) {
		mustApply(t, s, "u1", trashProject("P", 300))
		if _, err := s.Purge(ctx, "u1", "project", []string{"P"}); err != nil {
			t.Fatal(err)
		}
	}
	purge := func(t *testing.T, s *Service, id string) {
		if _, err := s.Purge(ctx, "u1", "task", []string{id}); err != nil {
			t.Fatal(err)
		}
	}
	for name, c := range map[string]struct {
		clean func(t *testing.T, s *Service)
		want  string // the completion's project_id, or "gone"
	}{
		"project purged while the original is in the Trash": {trashP, "null"},
		"original purged first": {func(t *testing.T, s *Service) {
			purge(t, s, "Water")
			expect(t, s, record, "project_id", `"P"`) // stays until P is purged
			trashP(t, s)
		}, "null"},
		"empty trash": {func(t *testing.T, s *Service) {
			mustApply(t, s, "u1", trashProject("P", 300))
			if _, err := s.PurgeTrash(ctx, "u1"); err != nil {
				t.Fatal(err)
			}
		}, "null"},
		"the copy was deleted too": {func(t *testing.T, s *Service) {
			mustApply(t, s, "u1", op("drop", "task", "Copy", "deleted_at", "250", 250, "A"))
			trashP(t, s)
		}, "gone"},
	} {
		t.Run(name, func(t *testing.T) {
			s := sharedGarden(t)
			mustApply(t, s, "u1", taskOps("Water", `"P"`, 100, "A", [2]string{"recurrence", `"every day"`}, [2]string{"created_at", "90"})...)
			mustApply(t, s, "u1", recordOps("Water", "2026-10-01", `"P"`, 100)...)
			mustApply(t, s, "u1", movedOps("Water", "Copy", `"Q"`, 200)...)
			c.clean(t, s)
			field := "project_id"
			if c.want == "gone" {
				field = "title"
			}
			expect(t, s, record, field, c.want)
		})
	}
}

func TestPurgeKeepsCompletionsFromBeforeASplitThatMovedToASharedProject(t *testing.T) {
	ctx := context.Background()
	s := sharedGarden(t)
	mustApply(t, s, "u1", taskOps("Water", `"P"`, 100, "A", [2]string{"completed_at", "150"})...)
	next := PieceID("Water", "2026-10-05")
	mustApply(t, s, "u1", taskOps(next, `"P"`, 100, "A", [2]string{"created_at", "90"}, [2]string{"recurrence", `"every day"`},
		[2]string{"split_from", `{"series":"Water","date":"2026-10-05"}`})...)
	mustApply(t, s, "u1", recordOps("Water", "2026-10-01", `"P"`, 100)...)
	mustApply(t, s, "u1", movedOps(next, "Copy", `"Q"`, 200)...)
	// The original of the moved piece leaves the Trash before the project does.
	if _, err := s.Purge(ctx, "u1", "task", []string{next}); err != nil {
		t.Fatal(err)
	}
	mustApply(t, s, "u1", trashProject("P", 300))
	if _, err := s.PurgeTrash(ctx, "u1"); err != nil {
		t.Fatal(err)
	}
	expect(t, s, OccurrenceID("Water", "2026-10-01"), "project_id", "null")
	expect(t, s, "Water", "project_id", "null")
}

func TestLateSyncAfterASharedCleanUpReachesTheOwnersInbox(t *testing.T) {
	ctx := context.Background()
	s := newTestService(t)
	seedUsers(t, s, "u1", "bob")
	mustApply(t, s, "u1", op("p", "project", "P", "name", `"Shared"`, 100, "A"))
	if _, err := s.AddMember(ctx, "u1", "P", "bob", RoleEditor); err != nil {
		t.Fatal(err)
	}
	mustApply(t, s, "u1", trashProject("P", 300))
	if _, err := s.PurgeTrash(ctx, "u1"); err != nil {
		t.Fatal(err)
	}

	seen := cursorOf(t, s) // the owner's web app has synced the clean-up
	owner := s.Notifier().Subscribe("u1", "A")
	defer s.Notifier().Unsubscribe(owner)
	res := mustApply(t, s, "bob", taskOps("Bobs", `"P"`, 200, "B")...)
	if !slices.Contains(res.Audience, "u1") {
		t.Errorf("audience = %v, want the owner woken", res.Audience)
	}
	s.NotifyApplied(res, "B")
	// A device skips a wake-up whose cursor is not newer than its own.
	if seq, ok := recv(t, owner, time.Second); !ok || (seq != MembershipWake && seq <= seen) {
		t.Errorf("owner's wake-up = %d, %v; want no cursor, or one after %d", seq, ok, seen)
	}
	tasks, err := s.List(ctx, "u1", "task", false)
	if err != nil {
		t.Fatal(err)
	}
	if len(tasks) != 1 || StringOf(tasks[0]["title"]) != "Bobs" || !IsNull(tasks[0]["project_id"]) {
		got, _ := json.Marshal(tasks)
		t.Fatalf("owner's tasks = %s, want a copy of Bobs in the Inbox", got)
	}
	if got := storedIn(t, s, ProjectScope("P"), "Bobs", "title"); got != "gone" {
		t.Errorf("original = %s, want gone", got)
	}
	// Bob's own pull removes it.
	pull, err := s.PullAll(ctx, "bob", 0, "B", 0)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(pull.Purged, PurgedEntity{Entity: "task", EntityID: "Bobs"}) {
		t.Errorf("bob's purged = %v", pull.Purged)
	}
}
