package sync

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

// OpenSpec change sync-keeps-every-change.

func (f *sharingFixture) pastKinds(user string, cursor int64, kinds ...string) []Op {
	f.t.Helper()
	var all []Op
	in := PastKinds{Kinds: kinds}
	for {
		p, err := f.s.PastKinds(f.ctx, user, cursor, in)
		if err != nil {
			f.t.Fatal(err)
		}
		all = append(all, p.Ops...)
		if !p.More {
			return all
		}
		if p.After <= in.After {
			f.t.Fatalf("no progress after %d", in.After)
		}
		in.After = p.After
	}
}

func TestPastKindsServesOnlyTheNamedKinds(t *testing.T) {
	f := newSharing(t)
	f.add("alice", "bob", RoleEditor)
	var ops []Op
	for i := range 700 {
		id := fmt.Sprintf("g%d", i)
		ops = append(ops, f.op("goal", id, "title", `"Made up"`), f.op("goal", id, "created_at", `1`))
	}
	for batch := range slices.Chunk(ops, 500) {
		f.apply("alice", "A", batch...)
	}
	f.apply("alice", "A", f.op("section", "s1", "name", `"Shared"`), f.op("section", "s1", "project_id", `"p"`))
	cursor, err := f.s.Cursor(f.ctx, "alice")
	if err != nil {
		t.Fatal(err)
	}
	f.apply("alice", "A", f.op("goal", "later", "title", `"After the cursor"`))

	got := f.pastKinds("alice", cursor, "goal", "goal", "not_a_kind")
	if len(got) != 1400 {
		t.Fatalf("got %d ops, want 1400", len(got))
	}
	for i, o := range got {
		if o.Entity != "goal" || o.EntityID == "later" || (i > 0 && o.Seq <= got[i-1].Seq) {
			t.Fatalf("op %d = %+v", i, o)
		}
	}
	// Another account gets what it may see, and nothing else.
	if got := f.pastKinds("bob", cursor, "goal"); len(got) != 0 {
		t.Fatalf("bob got alice's goals: %d", len(got))
	}
	if got := f.pastKinds("bob", cursor, "section"); len(got) != 2 {
		t.Fatalf("bob's shared section = %+v", got)
	}
	if got := f.pastKinds("alice", cursor, "not_a_kind"); len(got) != 0 {
		t.Fatalf("unknown kind = %+v", got)
	}
}

func TestPastKindsReadsNoWholeLog(t *testing.T) {
	f := newSharing(t)
	rows, err := f.s.db.Query("EXPLAIN QUERY PLAN "+pastKindsQuery(2, 1), "user:alice", "project:p", "goal", 0, 10, "user:alice", "project:p", 10)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var plan []string
	for rows.Next() {
		var a, b, c int
		var s string
		if err := rows.Scan(&a, &b, &c, &s); err != nil {
			t.Fatal(err)
		}
		plan = append(plan, s)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	all := strings.Join(plan, "\n")
	if !strings.Contains(all, "ops_entity") || strings.Contains(all, "SCAN o") || strings.Contains(all, "SCAN scope_fields") {
		t.Fatalf("plan:\n%s", all)
	}
}

// Once a comment of a batch is refused, the later ones wait with it, even when
// the minute ends while the batch is read.
func TestCommentLimitKeepsTheBatchInOrder(t *testing.T) {
	f := newSharing(t)
	f.s.SetCommentRateLimit(1, time.Minute)
	at, calls := time.Now(), 0
	f.s.commentLimiter.now = func() time.Time {
		if calls++; calls > 2 {
			return at.Add(2 * time.Minute)
		}
		return at
	}
	var ops []Op
	for _, id := range []string{"c1", "c2", "c3"} {
		ops = append(ops, f.commentOps(id, "t1", "alice", "ok")...)
	}
	res := f.apply("alice", "A", ops...)
	if !slices.Contains(reasons(res), ReasonRateLimited) || f.field("alice", "comment", "c1", "author_id") == "<none>" {
		t.Fatalf("batch = %+v", res)
	}
	for _, id := range []string{"c2", "c3"} {
		if f.field("alice", "comment", id, "author_id") != "<none>" {
			t.Fatalf("%s went ahead of an earlier comment", id)
		}
	}
	// The same ops go through in the next minute, once each.
	if res := f.apply("alice", "A", ops[5:10]...); len(res.Rejected) != 0 || res.Applied != 5 {
		t.Fatalf("next minute = %+v", res)
	}
	if res := f.apply("alice", "A", ops[5:10]...); res.Duplicates != 5 || res.Applied != 0 {
		t.Fatalf("sent twice = %+v", res)
	}
}
