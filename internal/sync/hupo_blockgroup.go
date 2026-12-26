package sync

// Hupomnemata only (HUPOMNEMATA.md, change hupo-site-block-groups, design D1).
//
// block_group: a group of sites the Hupomnemata menu bar blocks on the Mac.
// Personal like a frame; ids are per account. Declared here, not in ops.go,
// so no upstream line changes (ops.go is at internal/codesize's file limit):
// init adds it to Schema and to Plural as "block-groups", which also puts it
// in GET /api/v1/export (deleted groups as tombstones, like frames). The
// dedicated routes in internal/httpapi/blockgroups.go shadow every generic
// /api/v1/{collection} route for that name. TestGeneratedOpSchema reads ops.go
// only, so the web app's generated schema does not know the entity and the web
// ignores its ops. No field is a content field: the menu bar cannot encrypt,
// so an encrypted account stores groups in plain text, like themes.

// BlockGroupPlural is the REST collection and export key of block_group.
const BlockGroupPlural = "block-groups"

func init() {
	Schema["block_group"] = map[string]Field{
		"name":              {Kind: kString, Default: `""`},
		"domains":           {Kind: kStringList, Default: `[]`},
		"enabled":           {Kind: kBool, Default: `true`},
		"block_in_focus":    {Kind: kBool, Default: `false`},
		"block_on_schedule": {Kind: kBool, Default: `false`},
		"daily_limit_on":    {Kind: kBool, Default: `false`},
		// ISO weekdays, a comma list such as "1,2,3,4,5".
		"schedule_days": {Kind: kWeekdays, Default: `"1,2,3,4,5"`},
		// Floating wall times "HH:MM"; from after to is a window past midnight.
		"schedule_from":       {Kind: kClock, Default: `"09:00"`},
		"schedule_to":         {Kind: kClock, Default: `"17:00"`},
		"daily_limit_minutes": {Kind: kPositiveInt, Default: `30`},
		"position":            {Kind: kNumber, Default: `0`},
		"created_at":          {Kind: kNumber, Default: `0`},
		"updated_at":          {Kind: kNumber, Default: `0`},
		"deleted_at":          {Kind: kNullableNumber, Default: `null`},
	}
	Plural[BlockGroupPlural] = "block_group"
}
