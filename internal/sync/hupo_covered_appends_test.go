package sync

import "testing"

// Fork change hupo-rewrite-waiting-lines: a write that names the version it
// read empties the lines of that version; one that names none leaves them.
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
			rewrite := func(text, version string) error {
				op := f.op(entity, "x", "description", text)
				op.Device = "agent:t1"
				ctx := f.ctx
				if version != "" {
					ctx = WithBodyVersion(ctx, entity, "x", version)
				}
				_, err := f.s.ApplyStrict(ctx, "alice", []Op{op})
				return err
			}
			late := f.op(entity, "x", "appends.late", `"late"`) // an older clock than all that follows
			f.apply("alice", "A", f.op(entity, "x", "description", `"one"`))
			ahead := f.op(entity, "x", "appends.a", `"a"`)
			ahead.TS += 60_000 // a device whose clock runs a minute fast
			f.apply("alice", "S", ahead, f.op(entity, "x", "appends.b", `"b"`))
			// Without a version nobody says the lines were read: they stay.
			if err := rewrite(`"two"`, ""); err != nil || len(info().Appends) != 2 {
				t.Fatalf("unnamed rewrite: %v, %+v", err, info().Appends)
			}
			// A line that arrives later with an older clock changes the version too.
			read := info().Version
			f.apply("alice", "B", late)
			if err := rewrite(`"three"`, read); err == nil {
				t.Fatal("a version read before the late line was accepted")
			}
			if len(info().Appends) != 3 {
				t.Fatalf("a refused rewrite cleared lines: %+v", info().Appends)
			}
			if err := rewrite(`"three"`, info().Version); err != nil {
				t.Fatal(err)
			}
			if got := info().Appends; len(got) != 0 {
				t.Fatalf("waiting after the rewrite: %+v", got)
			}
		})
	}
}
