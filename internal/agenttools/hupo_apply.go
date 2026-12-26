package agenttools

import (
	"context"
	"errors"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// applyOps is ApplyStrict in batches of at most MaxOpsPerRequest, an entity's
// ops always in one (fork change hupo-habit-pause): a long pause writes a
// record for each of its days. Like an away period, a batch refused part-way
// leaves skipped days only, and the same call sent again finishes it, because
// the change that sets the pause comes last. Up to the limit it is one batch.
func (r *Registry) applyOps(ctx context.Context, userID string, ops []opsync.Op) (opsync.ApplyResult, error) {
	stored := false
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
			return part, partly(stored, err)
		}
		stored = true
		if part.Applied > 0 {
			r.sync.NotifyApplied(part, ops[0].Device)
		}
		ops = ops[cut:]
	}
	res, err := r.sync.ApplyStrict(ctx, userID, ops)
	return res, partly(stored, err)
}

// partly is err, saying so when an earlier batch of the same call is stored: a
// refused batch's own message (applyError) says nothing was applied.
func partly(stored bool, err error) error {
	if !stored || err == nil {
		return err
	}
	reason := "internal"
	var te *ToolError
	if errors.As(applyError(err), &te) && te.Code != "" {
		reason = te.Code
	}
	return &ToolError{Code: "partly_applied", Message: "part of the change was saved and the rest was not (" + reason + "); the same call sent again finishes it", Data: map[string]any{"reason": reason}}
}
