package importer

// Hupomnemata only (change hupo-site-block-groups): site block groups of an own
// export are held to the limits of the REST routes. The Mac refuses a whole set
// over one group outside them.

import (
	"encoding/json"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// ReasonBlockGroupCap skips a live group the account has no room for.
const ReasonBlockGroupCap = "over the 50 site groups an account can have"

var blockGroupDefaults = []string{"domains", "enabled", "block_in_focus", "block_on_schedule", "daily_limit_on",
	"schedule_days", "schedule_from", "schedule_to", "daily_limit_minutes"}

// blockGroupCheck returns the check of one valid block group row, called in
// file order: it answers the fields to write, or nil with the row's outcome
// set. It counts the live groups as the plan adds and deletes them.
func (pl *planner) blockGroupCheck() func(Row, []field, *RowResult) []field {
	live := map[string]bool{}
	for id, e := range pl.byKind[KindBlockGroup] {
		if !e.Deleted() {
			live[id] = true
		}
	}
	return func(row Row, fields []field, res *RowResult) []field {
		existing := pl.byKind[KindBlockGroup][row.SourceID]
		if !opsync.IsNull(row.Entity["deleted_at"]) {
			if pl.opts.Existing == "overwrite" {
				delete(live, row.SourceID)
			}
			return fields // a deleted group never reaches the Mac
		}
		fields, msg := checkBlockGroup(row, fields, existing)
		if msg != "" {
			res.Outcome, res.Reason = OutcomeError, msg
			return nil
		}
		if existing == nil && !live[row.SourceID] {
			if len(live) >= opsync.MaxBlockGroups {
				res.Outcome, res.Reason = OutcomeSkip, ReasonBlockGroupCap
				return nil
			}
			live[row.SourceID] = true
		}
		return fields
	}
}

// checkBlockGroup holds a live group to the limits of the REST routes and
// answers its fields as they are stored, or why it is refused. The op schema
// has already checked their types.
func checkBlockGroup(row Row, fields []field, existing opsync.Entity) ([]field, string) {
	if msg := opsync.CheckBlockGroupID(row.SourceID); msg != "" {
		return nil, msg
	}
	if _, has := row.Entity["name"]; !has && existing == nil {
		return nil, "name is required"
	}
	window := map[string]string{"schedule_from": existing.String("schedule_from"), "schedule_to": existing.String("schedule_to")}
	// A field neither the file nor the account has gets its default, as a create does.
	for _, f := range blockGroupDefaults {
		if _, has := row.Entity[f]; !has && existing[f] == nil {
			fields = append(fields, field{f, json.RawMessage(opsync.Schema[KindBlockGroup][f].Default)})
		}
	}
	for i, f := range fields {
		var msg string
		switch f.name {
		case "name":
			fields[i].value, msg = opsync.CheckBlockGroupName(f.value)
		case "domains":
			fields[i].value, msg = opsync.CheckBlockGroupDomains(f.value)
		case "daily_limit_minutes":
			fields[i].value, msg = opsync.CheckBlockGroupMinutes(f.value)
		case "schedule_from", "schedule_to":
			window[f.name] = opsync.StringOf(f.value)
		}
		if msg != "" {
			return nil, msg
		}
	}
	if window["schedule_from"] == window["schedule_to"] {
		return nil, opsync.BlockGroupWindowEmpty
	}
	return fields, ""
}
