package sync

import "testing"

// Project notes take pending appends under the rules of tasks and notes (fork
// change hupo-note-writes): the receipt checks run, and only those who may
// write the note may add to it.
func TestProjectAppendReceiptRules(t *testing.T) {
	f := newSharing(t)
	f.apply("alice", "A", f.op("project", "p1", "name", `"Fence"`), f.op("project", "p1", "description", `"first"`))
	if res := f.apply("alice", "S", f.op("project", "p1", "appends.a1", `"more"`)); len(res.Rejected) != 0 {
		t.Fatalf("append: %+v", res)
	}
	if res := f.apply("alice", "S", f.op("project", "p1", "appends.a1", `"other"`)); len(res.Rejected) != 1 || res.Rejected[0].Reason != ReasonAppendTaken {
		t.Fatalf("same id: %+v", res)
	}
	if res := f.apply("alice", "A", f.op("project", "p1", "appends.a1", `""`)); len(res.Rejected) != 0 {
		t.Fatalf("fold: %+v", res)
	}
	for role, want := range map[string]bool{RoleOwner: true, RoleAdmin: true, RoleEditor: true, RoleViewer: false} {
		if CanWrite(role, "project", "appends.a1") != want {
			t.Errorf("%s: %v", role, !want)
		}
	}
}
