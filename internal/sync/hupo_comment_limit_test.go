package sync

import (
	"slices"
	"testing"
	"time"
)

// OpenSpec change sync-keeps-every-change.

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
