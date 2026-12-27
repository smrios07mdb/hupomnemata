package sync

import "testing"

// Fork change hupo-note-writes: a rewrite that names the version it read
// empties the waiting lines of that version, and no others.
func TestRewriteCoversTheLinesOfItsVersion(t *testing.T) {
	for _, entity := range []string{"task", "project", "note"} {
		t.Run(entity, func(t *testing.T) {
			f := newSharing(t)
			info := func() BodyInfo {
				t.Helper()
				infos, err := f.s.BodyInfos(f.ctx, "alice", entity, "x")
				if err != nil {
					t.Fatal(err)
				}
				return infos["x"]
			}
			rewrite := func(text string, named bool) {
				t.Helper()
				op := f.op(entity, "x", "description", text)
				op.Device = "agent:t1"
				ctx := f.ctx
				if named {
					ctx = WithBodyVersion(ctx, entity, "x", info().Version)
				}
				if _, err := f.s.ApplyStrict(ctx, "alice", []Op{op}); err != nil {
					t.Fatal(err)
				}
			}
			late := f.op(entity, "x", "appends.late", `"late"`) // an older clock than all that follows
			f.apply("alice", "A", f.op(entity, "x", "description", `"one"`))
			f.apply("alice", "S", f.op(entity, "x", "appends.a", `"a"`), f.op(entity, "x", "appends.b", `"b"`))
			// Without a version nobody says the lines were read: they stay.
			rewrite(`"two"`, false)
			if n := len(info().Appends); n != 2 {
				t.Fatalf("unnamed rewrite left %d lines", n)
			}
			// A line that arrives later with an older clock leaves the version alone.
			read := info().Version
			f.apply("alice", "B", late)
			if info().Version != read {
				t.Fatal("the late line moved the version")
			}
			rewrite(`"three"`, true)
			if got := info().Appends; len(got) != 1 || got[0].ID != "late" {
				t.Fatalf("waiting after the rewrite: %+v", got)
			}
			if got := f.field("alice", entity, "x", "appends.a"); got != `""` {
				t.Fatalf("appends.a = %s", got)
			}
		})
	}
}
