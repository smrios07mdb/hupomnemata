package sync

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/OpenTodoApp/opentodo/internal/ids"
	"github.com/OpenTodoApp/opentodo/internal/store"
)

// Cleaning up a trashed project never erases a task nobody deleted
// (openspec/specs/hupo-trash-keeps-tasks). Before a project is purged, these
// live tasks leave it:
//
//   - a past completion of a repeating task that still exists goes with that task;
//   - a subtask of a task that stays goes with its parent;
//   - a task put into the project after it was trashed goes to the Inbox.
//
// Every other task of the project was in it when it was trashed and is erased
// with it. The web app keeps live tasks until the server has decided.

// hupoTrashDevice marks the clean-up's own moves. It is reserved like every
// server device, and a move it wrote never counts as a late arrival.
const hupoTrashDevice = ServerDevicePrefix + ":trash"

// hupoValue is one stored field and its clock.
type hupoValue struct {
	value  string
	ts     int64
	device string
}

// hupoPlace is where a surviving task lives. For an Inbox task, workspace is
// the workspace_id it takes ("" for the default workspace); keep means nobody
// knows any more, and the task keeps its own.
type hupoPlace struct {
	project, section, workspace string
	keep                        bool
}

// hupoKeeper decides, for one scope, which tasks of the cleared projects stay.
type hupoKeeper struct {
	ctx   context.Context
	tx    *sql.Tx
	scope string
	tasks map[string]map[string]hupoValue
	// cleared holds the projects being purged (or purged before), going the
	// tasks purged in the same run.
	cleared, going map[string]bool
	// split holds the ids that belong to a split series; rows is every task as
	// an Entity, built only when one is asked about.
	split  map[string]bool
	rows   []Entity
	places map[string]*hupoPlace
	// trashed caches each cleared project's deletion.
	trashed map[string]hupoValue
}

// hupoKeepTasks moves the tasks nobody deleted out of the projects among
// targets, inside the purge's transaction and before its cascades. In a shared
// project a task cannot leave its sharing scope, so the owner's Inbox gets a
// copy and the original is purged.
func (s *Service) hupoKeepTasks(ctx context.Context, tx *sql.Tx, targets []purgeTarget) error {
	projects := map[string][]string{}
	going := map[purgeTarget]bool{}
	for _, t := range targets {
		switch t.entity {
		case "project":
			projects[t.scope] = append(projects[t.scope], t.id)
		case "task":
			going[t] = true
		}
	}
	for scope, pids := range projects {
		var candidates []string
		for _, pid := range pids {
			live, err := store.AppendRows(ctx, tx, nil, store.ScanString, `SELECT f.entity_id FROM scope_fields f WHERE f.scope_id = ? AND f.entity = 'task' AND f.field = 'project_id' AND f.value = ?
				AND NOT EXISTS (SELECT 1 FROM scope_fields d WHERE d.scope_id = f.scope_id AND d.entity = 'task' AND d.entity_id = f.entity_id AND d.field = 'deleted_at' AND d.value != 'null')
				ORDER BY f.entity_id`, scope, QuoteJSON(pid))
			if err != nil {
				return err
			}
			candidates = append(candidates, live...)
		}
		if len(candidates) == 0 {
			continue
		}
		k := &hupoKeeper{ctx: ctx, tx: tx, scope: scope, cleared: map[string]bool{}, going: map[string]bool{}, places: map[string]*hupoPlace{}, trashed: map[string]hupoValue{}}
		for _, pid := range pids {
			k.cleared[pid] = true
		}
		for t := range going {
			if t.scope == scope {
				k.going[t.id] = true
			}
		}
		if err := k.load(); err != nil {
			return err
		}
		var kept []string
		for _, id := range candidates {
			p, err := k.place(id)
			if err != nil {
				return err
			}
			if p != nil {
				kept = append(kept, id)
			}
		}
		write := s.hupoMove
		if strings.HasPrefix(scope, ProjectScope("")) {
			write = s.hupoCopy
		}
		if err := write(k, kept); err != nil {
			return err
		}
	}
	return nil
}

// load reads the fields of the scope's tasks that decide where each one goes.
func (k *hupoKeeper) load() error {
	rows, err := k.tx.QueryContext(k.ctx, `SELECT entity_id, field, value, ts, device FROM scope_fields WHERE scope_id = ? AND entity = 'task'
		AND field IN ('project_id','section_id','parent_id','workspace_id','series_id','occurrence_date','split_from','completed_at','deleted_at')`, k.scope)
	if err != nil {
		return err
	}
	defer rows.Close()
	k.tasks, k.split = map[string]map[string]hupoValue{}, map[string]bool{}
	for rows.Next() {
		var id, field string
		var v hupoValue
		if err := rows.Scan(&id, &field, &v.value, &v.ts, &v.device); err != nil {
			return err
		}
		if k.tasks[id] == nil {
			k.tasks[id] = map[string]hupoValue{}
		}
		k.tasks[id][field] = v
		if field == "split_from" {
			if from, ok := DecodeSplitFrom(json.RawMessage(v.value)); ok {
				k.split[id], k.split[from.Series] = true, true
			}
		}
	}
	return rows.Err()
}

// text is a task's string field, "" when unset.
func (k *hupoKeeper) text(id, field string) string {
	return StringOf(json.RawMessage(k.tasks[id][field].value))
}

// set reports a field that holds something other than null.
func (k *hupoKeeper) set(id, field string) bool {
	return !IsNull(json.RawMessage(k.tasks[id][field].value))
}

// place is where a task lives after the clean-up, nil when it is gone.
func (k *hupoKeeper) place(id string) (*hupoPlace, error) {
	if k.tasks[id] == nil {
		return nil, nil
	}
	pid := k.text(id, "project_id")
	if !k.cleared[pid] {
		if k.going[id] {
			return nil, nil
		}
		return &hupoPlace{project: pid, section: k.text(id, "section_id"), workspace: k.text(id, "workspace_id")}, nil
	}
	if k.set(id, "deleted_at") {
		return nil, nil
	}
	if p, seen := k.places[id]; seen {
		return p, nil
	}
	k.places[id] = nil // a cycle of parents ends here
	p, err := k.ownersPlace(id)
	if err != nil {
		return nil, err
	}
	if p == nil {
		late, err := k.late(id, pid)
		if err != nil || !late {
			return nil, err
		}
		if p, err = k.inbox(pid); err != nil {
			return nil, err
		}
	}
	k.places[id] = p
	return p, nil
}

// ownersPlace is where the task id belongs to lives: the repeating task of a
// past completion (or another piece of it after a split), else a live parent.
// nil when neither stays.
func (k *hupoKeeper) ownersPlace(id string) (*hupoPlace, error) {
	if k.set(id, "completed_at") {
		series := k.text(id, "series_id")
		if series == "" {
			series = id // an earlier piece of a split series
		} else if p, err := k.place(series); err != nil || p != nil {
			return p, err
		}
		if k.split[series] {
			for _, piece := range k.lineage(series) {
				if piece == id || piece == series {
					continue
				}
				if p, err := k.place(piece); err != nil || p != nil {
					return p, err
				}
			}
		}
	}
	if parent := k.text(id, "parent_id"); parent != "" && !k.set(parent, "deleted_at") {
		return k.place(parent)
	}
	return nil, nil
}

// lineage lists the live pieces of the split series id belongs to.
func (k *hupoKeeper) lineage(id string) []string {
	if k.rows == nil {
		for tid, fields := range k.tasks {
			row := Entity{"id": JSONOf(tid)}
			for f, v := range fields {
				row[f] = json.RawMessage(v.value)
			}
			k.rows = append(k.rows, row)
		}
	}
	i := slices.IndexFunc(k.rows, func(e Entity) bool { return StringOf(e["id"]) == id })
	if i < 0 {
		return nil
	}
	var out []string
	for _, p := range lineageOf(id, k.rows[i], k.rows) {
		out = append(out, p.id)
	}
	return out
}

// late reports a task that reached project pid after it was trashed: written
// later, or received later from another device than the one that trashed it.
func (k *hupoKeeper) late(id, pid string) (bool, error) {
	in := k.tasks[id]["project_id"]
	if in.device == hupoTrashDevice {
		return false, nil
	}
	trashed, ok := k.trashed[pid]
	if !ok {
		err := k.tx.QueryRowContext(k.ctx, `SELECT ts, device FROM scope_fields WHERE scope_id = ? AND entity = 'project' AND entity_id = ? AND field = 'deleted_at'`,
			k.scope, pid).Scan(&trashed.ts, &trashed.device)
		if errors.Is(err, sql.ErrNoRows) {
			return true, nil // the project was purged before
		}
		if err != nil {
			return false, err
		}
		k.trashed[pid] = trashed
	}
	if in.ts > trashed.ts {
		return true, nil
	}
	if in.device == trashed.device {
		return false, nil // a device knows its own writes
	}
	arrived, err := k.arrival("task", id, "project_id", in)
	if err != nil {
		return false, err
	}
	trashedAt, err := k.arrival("project", pid, "deleted_at", trashed)
	return err == nil && arrived > trashedAt, err
}

// arrival is the op sequence number at which the server received a value.
func (k *hupoKeeper) arrival(entity, id, field string, v hupoValue) (int64, error) {
	var seq sql.NullInt64
	err := k.tx.QueryRowContext(k.ctx, `SELECT MIN(o.seq) FROM ops o JOIN op_scopes s ON s.seq = o.seq
		WHERE o.entity_id = ? AND o.entity = ? AND o.field = ? AND o.ts = ? AND o.device = ? AND s.scope_id = ?`,
		id, entity, field, v.ts, v.device, k.scope).Scan(&seq)
	return seq.Int64, err
}

// inbox is the Inbox of the workspace project pid was in: its top-level
// project's workspace_id.
func (k *hupoKeeper) inbox(pid string) (*hupoPlace, error) {
	p := &hupoPlace{keep: true}
	for range maxDepth {
		var rows int
		var parent, ws sql.NullString
		if err := k.tx.QueryRowContext(k.ctx, `SELECT COUNT(*), MAX(CASE WHEN field = 'parent_id' THEN value END), MAX(CASE WHEN field = 'workspace_id' THEN value END)
			FROM scope_fields WHERE entity = 'project' AND entity_id = ?`, pid).Scan(&rows, &parent, &ws); err != nil {
			return nil, err
		}
		if rows == 0 {
			break // purged, or a parent that is
		}
		p.workspace, p.keep = StringOf(json.RawMessage(ws.String)), false
		if pid = StringOf(json.RawMessage(parent.String)); pid == "" {
			break
		}
	}
	return p, nil
}

// hupoMove writes the new place of each kept task. A move takes the timestamp
// just after the value it replaces, so a change a person made later, still
// waiting on an offline device, wins over it.
func (s *Service) hupoMove(k *hupoKeeper, kept []string) error {
	author := strings.TrimPrefix(k.scope, PersonalScope(""))
	now := s.now().UnixMilli()
	for _, id := range kept {
		p := k.places[id]
		moves := map[string]string{"project_id": p.project, "section_id": p.section}
		if p.project == "" && !p.keep {
			moves["workspace_id"] = p.workspace
		}
		if parent := k.text(id, "parent_id"); parent != "" {
			stays, err := k.place(parent)
			if err != nil {
				return err
			}
			if stays == nil {
				moves["parent_id"] = ""
			}
		}
		for field, to := range moves {
			if k.text(id, field) == to {
				continue
			}
			value := json.RawMessage("null")
			if to != "" {
				value = JSONOf(to)
			}
			before, ok := k.tasks[id][field]
			if !ok {
				before = k.tasks[id]["project_id"]
			}
			op := Op{ID: ids.New(), Entity: "task", EntityID: id, Field: field, Value: value, TS: before.ts + 1, Device: hupoTrashDevice}
			if _, err := writeOp(k.ctx, k.tx, author, op, k.scope, now, newChangeTracker(author)); err != nil {
				return err
			}
		}
	}
	return nil
}

// hupoCopy copies each kept task of a shared project into its owner's Inbox,
// as deleting a shared project does with its open tasks.
func (s *Service) hupoCopy(k *hupoKeeper, kept []string) error {
	var owner string
	err := k.tx.QueryRowContext(k.ctx, `SELECT owner_id FROM project_scopes WHERE project_id = ?`, strings.TrimPrefix(k.scope, ProjectScope(""))).Scan(&owner)
	if err != nil {
		return err
	}
	copies := map[string]string{}
	for _, id := range kept {
		copies[id] = ids.NameID("trash-keep", id)
	}
	now := s.now().UnixMilli()
	for _, id := range kept {
		rows, err := k.tx.QueryContext(k.ctx, `SELECT field, value, ts FROM scope_fields WHERE scope_id = ? AND entity = 'task' AND entity_id = ? ORDER BY field`, k.scope, id)
		if err != nil {
			return err
		}
		var ops []Op
		for rows.Next() {
			op := Op{ID: ids.New(), Entity: "task", EntityID: copies[id], Device: hupoTrashDevice}
			var value string
			if err := rows.Scan(&op.Field, &value, &op.TS); err != nil {
				rows.Close()
				return err
			}
			op.Value = json.RawMessage(value)
			switch op.Field {
			case "project_id", "section_id", "workspace_id", "rotation", "blocked_by", "split_from":
				continue
			case "assignee_id":
				if StringOf(op.Value) != owner {
					continue
				}
			case "parent_id", "series_id":
				to, ok := copies[StringOf(op.Value)]
				if !ok {
					continue
				}
				op.Value = JSONOf(to)
			}
			ops = append(ops, op)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if ws := k.places[id].workspace; ws != "" && len(ops) > 0 {
			ops = append(ops, Op{ID: ids.New(), Entity: "task", EntityID: copies[id], Field: "workspace_id", Value: JSONOf(ws), TS: ops[0].TS, Device: hupoTrashDevice})
		}
		for _, op := range ops {
			if _, err := writeOp(k.ctx, k.tx, owner, op, PersonalScope(owner), now, newChangeTracker(owner)); err != nil {
				return err
			}
		}
	}
	return nil
}

// hupoRehome moves what a device that synced late put into a project that was
// already cleaned up. A shared project's scope is left alone: nothing erases
// what arrives there.
func (b *applyBatch) hupoRehome(ops []Op) error {
	var targets []purgeTarget
	seen := map[string]bool{}
	for _, op := range ops {
		if op.Entity != "task" || op.Field != "project_id" {
			continue
		}
		pid := StringOf(op.Value)
		if pid == "" || seen[pid] {
			continue
		}
		seen[pid] = true
		gone, err := b.pc.purged("project", pid)
		if err != nil {
			return err
		}
		if gone {
			targets = append(targets, purgeTarget{b.acc.personal, "project", pid})
		}
	}
	if len(targets) == 0 {
		return nil
	}
	b.touched[b.acc.personal] = true
	return b.s.hupoKeepTasks(b.ctx, b.tx, targets)
}
