package sync

import (
	"slices"

	"github.com/OpenTodoApp/opentodo/internal/ids"
	"github.com/OpenTodoApp/opentodo/internal/store"
)

// hupoCoveredAppends are the ops that empty the pending appends a rewrite
// replaces (fork change hupo-note-writes). A writer that names the body version
// it read has read the lines still waiting under that version, so its text takes
// their place; left waiting, the next device would add them again below it. Call
// it once checkBodyVersion passed, in the same transaction.
//
// A line that reached the server after the version was made, with an older
// clock, did not change the version: the writer may not have seen it, so it
// stays waiting.
func (b *applyBatch) hupoCoveredAppends(ops []Op) ([]Op, error) {
	checks, _ := b.ctx.Value(bodyVersionKey{}).([]bodyCheck)
	scopes := b.acc.scopes()
	var out []Op
	for _, c := range checks {
		i := slices.IndexFunc(ops, func(op Op) bool {
			return op.Entity == c.entity && op.EntityID == c.id && op.Field == "description"
		})
		if i < 0 || b.docs[c.entity+"\x00"+c.id] {
			continue
		}
		type waiting struct {
			field string
			ts    int64
		}
		list, err := store.AppendRows(b.ctx, b.tx, nil, func(s store.Scanner) (w waiting, err error) {
			return w, s.Scan(&w.field, &w.ts)
		}, `WITH body AS (
				SELECT f.field, f.value, f.ts, f.device, (SELECT MAX(o.seq) FROM ops o WHERE o.entity_id = f.entity_id AND o.entity = f.entity
					AND o.field = f.field AND o.ts = f.ts AND o.device = f.device) AS seq
				FROM scope_fields f WHERE f.entity = ? AND f.entity_id = ? AND f.scope_id IN (`+placeholders(len(scopes))+`)
				AND (f.field IN ('description', 'notes_doc') OR f.field LIKE 'appends.%'))
			SELECT field, ts FROM body WHERE field LIKE 'appends.%' AND value != '""'
			AND COALESCE(seq, 0) <= COALESCE((SELECT MAX(seq) FROM body WHERE (ts, device) = (SELECT ts, device FROM body ORDER BY ts DESC, device DESC LIMIT 1)), 0)
			ORDER BY field`, append([]any{c.entity, c.id}, anys(scopes)...)...)
		if err != nil {
			return nil, err
		}
		by := ops[i]
		for _, w := range list {
			out = append(out, Op{ID: ids.NameID("covered-append", by.ID+":"+w.field), Entity: c.entity, EntityID: c.id, Field: w.field,
				Value: []byte(`""`), TS: max(by.TS, w.ts+1), Device: by.Device})
		}
	}
	return out, nil
}
