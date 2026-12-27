package sync

import (
	"slices"

	"github.com/OpenTodoApp/opentodo/internal/ids"
)

// hupoCoveredAppends are the ops that empty the pending appends a rewrite
// replaces (fork change hupo-rewrite-waiting-lines). A writer that names the
// body version it read has read the lines that version names (waitingMark), so
// its text takes their place; left waiting, the next device would add them
// again below it. Call it once checkBodyVersion passed, in the same
// transaction: the lines pending then are exactly those named.
func (b *applyBatch) hupoCoveredAppends(ops []Op) ([]Op, error) {
	checks, _ := b.ctx.Value(bodyVersionKey{}).([]bodyCheck)
	var out []Op
	for _, c := range checks {
		i := slices.IndexFunc(ops, func(op Op) bool {
			return op.Entity == c.entity && op.EntityID == c.id && op.Field == "description"
		})
		if i < 0 || b.docs[c.entity+"\x00"+c.id] {
			continue
		}
		infos, err := bodyInfos(b.ctx, b.tx, b.acc.scopes(), c.entity, []string{c.id})
		if err != nil {
			return nil, err
		}
		by := ops[i]
		for _, a := range infos[c.id].Appends {
			field := AppendPrefix + a.ID
			// After the line's own clock, also when a device's is ahead.
			out = append(out, Op{ID: ids.NameID("covered-append", by.ID+":"+field), Entity: c.entity, EntityID: c.id, Field: field,
				Value: []byte(`""`), TS: max(by.TS, a.ts+1), Device: by.Device})
		}
	}
	return out, nil
}
