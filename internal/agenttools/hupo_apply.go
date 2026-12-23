package agenttools

import (
	"context"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// applyOps is ApplyStrict in batches of at most MaxOpsPerRequest, an entity's
// ops always in one (fork change hupo-habit-pause): a long pause writes a
// record for each of its days. Like an away period, a batch refused part-way
// leaves skipped days only, and the same call sent again finishes it, because
// the change that sets the pause comes last. Up to the limit it is one batch.
func (r *Registry) applyOps(ctx context.Context, userID string, ops []opsync.Op) (opsync.ApplyResult, error) {
	var res opsync.ApplyResult
	for len(ops) > opsync.MaxOpsPerRequest {
		cut := opsync.MaxOpsPerRequest
		for cut > 0 && ops[cut].EntityID == ops[cut-1].EntityID {
			cut--
		}
		if cut == 0 {
			break
		}
		part, err := r.sync.ApplyStrict(ctx, userID, ops[:cut])
		if err != nil {
			return res, err
		}
		if part.Applied > 0 {
			r.sync.NotifyApplied(part, ops[0].Device)
		}
		ops = ops[cut:]
	}
	return r.sync.ApplyStrict(ctx, userID, ops)
}
