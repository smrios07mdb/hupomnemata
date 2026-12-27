package sync

import (
	"context"
	"database/sql"
	"fmt"
	"slices"
)

// Hupomnemata fork only (OpenSpec change sync-keeps-every-change, D1).
//
// An app skips ops of an entity kind it does not know, and its cursor passes
// them. Once updated, it names the kinds it learned and gets their past ops
// here, page by page, beside the regular pull.

// PastKinds asks for the stored ops of some kinds from the log's start.
type PastKinds struct {
	Kinds []string `json:"kinds"`
	// After is the After of the last page the device applied (0: none).
	After int64 `json:"after"`
}

// PastKindsPage is one page of PastKinds, in seq order.
type PastKindsPage struct {
	Ops   []Op  `json:"ops"`
	After int64 `json:"after"`
	More  bool  `json:"more"`
}

// PastKinds returns the next page of the ops of in.Kinds the user can see, after
// in.After and up to cursor: later ones arrive through the regular pull. Kinds
// this server does not know have no ops and are left out. The device's own ops
// are included: applying one again changes nothing.
func (s *Service) PastKinds(ctx context.Context, userID string, cursor int64, in PastKinds) (PastKindsPage, error) {
	out := PastKindsPage{Ops: []Op{}, After: in.After}
	var kinds []any
	for _, k := range in.Kinds {
		if _, ok := Schema[k]; ok && !slices.Contains(kinds, any(k)) {
			kinds = append(kinds, k)
		}
	}
	if len(kinds) == 0 || in.After >= cursor {
		return out, nil
	}
	tx, err := s.reader().BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	acc, err := loadAccess(ctx, tx, userID)
	if err != nil {
		return out, err
	}
	var scopes []any
	for _, sc := range acc.scopes() {
		scopes = append(scopes, sc)
	}
	args := slices.Concat(scopes, kinds, []any{in.After, cursor}, scopes, []any{MaxOpsPerRequest + 1})
	rows, err := tx.QueryContext(ctx, pastKindsQuery(len(scopes), len(kinds)), args...)
	if err != nil {
		return out, fmt.Errorf("past kinds: %w", err)
	}
	defer rows.Close()
	size := 0
	for rows.Next() {
		op, err := scanOp(rows)
		if err != nil {
			return out, err
		}
		if len(out.Ops) == MaxOpsPerRequest || (len(out.Ops) > 0 && size+len(op.Value) > s.pullBytes()) {
			out.More = true
			break
		}
		size += len(op.Value)
		out.After = op.Seq
		out.Ops = append(out.Ops, op)
	}
	return out, rows.Err()
}

// pastKindsQuery finds the entities of the kinds first (scope_fields' key), then
// their ops (ops_entity), so it never walks the whole log of the scopes.
func pastKindsQuery(scopes, kinds int) string {
	return `WITH ids AS MATERIALIZED (SELECT DISTINCT entity, entity_id FROM scope_fields
			WHERE scope_id IN (` + placeholders(scopes) + `) AND entity IN (` + placeholders(kinds) + `))
		SELECT o.seq,o.op_id,o.entity,o.entity_id,o.field,o.value,o.ts,o.device,o.user_id
		FROM ids CROSS JOIN ops o ON o.entity_id = ids.entity_id AND o.entity = ids.entity
		WHERE o.seq > ? AND o.seq <= ? AND (SELECT scope_id FROM op_scopes WHERE seq = o.seq) IN (` + placeholders(scopes) + `)
		ORDER BY o.seq LIMIT ?`
}
