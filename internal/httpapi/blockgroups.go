package httpapi

// Hupomnemata only (HUPOMNEMATA.md, change hupo-site-block-groups).
//
// Site block groups: the sites the Hupomnemata menu bar blocks on the Mac
// during focus, on a schedule or past a daily allowance. A personal entity
// written through the op log, modelled on frames.go. The entity is declared in
// internal/sync/hupo_blockgroup.go, whose Plural entry "block-groups" also puts
// it in the export; these routes shadow every generic /api/v1/{collection}
// route for that name, so no write skips the checks here. Reads accept every token
// scope; writes are refused to `read` and `agent` tokens by the scope check.
// JSON is camelCase; invalid values answer 400 naming the field. The server
// stores and checks groups; the Mac enforces the last list it read.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/OpenTodoApp/opentodo/internal/frames"
	"github.com/OpenTodoApp/opentodo/internal/ids"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

const (
	maxBlockGroups        = 50
	maxBlockGroupName     = 80
	maxBlockGroupDomains  = 200
	maxBlockGroupMinutes  = 1440
	blockGroupsCollection = opsync.BlockGroupPlural
)

func (s *Server) registerBlockGroupRoutes(mux *routes) {
	mux.handle("GET /api/v1/block-groups", signedIn, s.handleListBlockGroups)
	mux.handle("POST /api/v1/block-groups", signedIn, s.handleCreateBlockGroup)
	mux.handle("GET /api/v1/block-groups/{id}", signedIn, s.handleGetBlockGroup)
	mux.handle("PATCH /api/v1/block-groups/{id}", signedIn, s.handlePatchBlockGroup)
	mux.handle("DELETE /api/v1/block-groups/{id}", signedIn, s.handleDeleteBlockGroup)
}

// blockGroupBody is a POST or PATCH body: nil is absent.
type blockGroupBody struct {
	Name              json.RawMessage `json:"name"`
	Domains           json.RawMessage `json:"domains"`
	Enabled           json.RawMessage `json:"enabled"`
	BlockInFocus      json.RawMessage `json:"blockInFocus"`
	BlockOnSchedule   json.RawMessage `json:"blockOnSchedule"`
	DailyLimitOn      json.RawMessage `json:"dailyLimitOn"`
	ScheduleDays      json.RawMessage `json:"scheduleDays"`
	ScheduleFrom      json.RawMessage `json:"scheduleFrom"`
	ScheduleTo        json.RawMessage `json:"scheduleTo"`
	DailyLimitMinutes json.RawMessage `json:"dailyLimitMinutes"`
	Position          json.RawMessage `json:"position"`
}

// blockGroupField is one REST field: its JSON name, its op field and how a
// value is checked and turned into the op value.
type blockGroupField struct {
	json, op string
	raw      func(blockGroupBody) json.RawMessage
	check    func(json.RawMessage) (json.RawMessage, string)
}

var blockGroupFields = []blockGroupField{
	{"name", "name", func(b blockGroupBody) json.RawMessage { return b.Name }, checkBlockGroupName},
	{"domains", "domains", func(b blockGroupBody) json.RawMessage { return b.Domains }, checkBlockGroupDomains},
	{"enabled", "enabled", func(b blockGroupBody) json.RawMessage { return b.Enabled }, checkBlockGroupBool("enabled")},
	{"blockInFocus", "block_in_focus", func(b blockGroupBody) json.RawMessage { return b.BlockInFocus }, checkBlockGroupBool("blockInFocus")},
	{"blockOnSchedule", "block_on_schedule", func(b blockGroupBody) json.RawMessage { return b.BlockOnSchedule }, checkBlockGroupBool("blockOnSchedule")},
	{"dailyLimitOn", "daily_limit_on", func(b blockGroupBody) json.RawMessage { return b.DailyLimitOn }, checkBlockGroupBool("dailyLimitOn")},
	{"scheduleDays", "schedule_days", func(b blockGroupBody) json.RawMessage { return b.ScheduleDays }, checkBlockGroupDays},
	{"scheduleFrom", "schedule_from", func(b blockGroupBody) json.RawMessage { return b.ScheduleFrom }, checkBlockGroupClock("scheduleFrom")},
	{"scheduleTo", "schedule_to", func(b blockGroupBody) json.RawMessage { return b.ScheduleTo }, checkBlockGroupClock("scheduleTo")},
	{"dailyLimitMinutes", "daily_limit_minutes", func(b blockGroupBody) json.RawMessage { return b.DailyLimitMinutes }, checkBlockGroupMinutes},
	{"position", "position", func(b blockGroupBody) json.RawMessage { return b.Position }, checkBlockGroupPosition},
}

// blockGroupOps checks every field present in b and returns the op values by
// op field, or the refused REST field and its message.
func blockGroupOps(b blockGroupBody) (map[string]json.RawMessage, string, string) {
	out := map[string]json.RawMessage{}
	for _, f := range blockGroupFields {
		raw := f.raw(b)
		if raw == nil {
			continue
		}
		v, msg := f.check(raw)
		if msg != "" {
			return nil, f.json, msg
		}
		out[f.op] = v
	}
	return out, "", ""
}

func checkBlockGroupName(raw json.RawMessage) (json.RawMessage, string) {
	var v string
	if json.Unmarshal(raw, &v) != nil {
		return nil, "name must be a string"
	}
	v = strings.TrimSpace(v)
	if v == "" || utf8.RuneCountInString(v) > maxBlockGroupName {
		return nil, fmt.Sprintf("name must be 1 to %d characters", maxBlockGroupName)
	}
	return json.RawMessage(opsync.QuoteJSON(v)), ""
}

// validDomain is the menu bar shell's valid_domain (menubar/src-tauri/src/blocker.rs):
// 1 to 253 of a-z, 0-9, '.', '-', at least one dot, no "..", not starting or
// ending with '.' or '-'.
func validDomain(d string) bool {
	if len(d) < 1 || len(d) > 253 || !strings.Contains(d, ".") || strings.Contains(d, "..") {
		return false
	}
	for i := 0; i < len(d); i++ {
		c := d[i]
		if (c < 'a' || c > 'z') && (c < '0' || c > '9') && c != '.' && c != '-' {
			return false
		}
	}
	first, last := d[0], d[len(d)-1]
	return first != '.' && first != '-' && last != '.' && last != '-'
}

// checkBlockGroupDomains lowercases and trims each domain, keeps a leading
// "www." as typed, drops duplicates and refuses anything the shell would not
// match.
func checkBlockGroupDomains(raw json.RawMessage) (json.RawMessage, string) {
	var list []string
	if json.Unmarshal(raw, &list) != nil || list == nil {
		return nil, "domains must be a list of domains such as \"example.com\""
	}
	out := []string{}
	for _, d := range list {
		d = strings.ToLower(strings.TrimSpace(d))
		if !validDomain(d) {
			return nil, fmt.Sprintf("%q is not a site address: give a domain such as example.com, without https:// or a path", d)
		}
		if !slices.Contains(out, d) {
			out = append(out, d)
		}
	}
	if len(out) > maxBlockGroupDomains {
		return nil, fmt.Sprintf("domains holds at most %d sites", maxBlockGroupDomains)
	}
	b, _ := json.Marshal(out)
	return b, ""
}

func checkBlockGroupBool(name string) func(json.RawMessage) (json.RawMessage, string) {
	return func(raw json.RawMessage) (json.RawMessage, string) {
		var v bool
		if json.Unmarshal(raw, &v) != nil {
			return nil, name + " must be true or false"
		}
		return json.RawMessage(strconv.FormatBool(v)), ""
	}
}

// checkBlockGroupDays takes ISO weekdays 1 (Monday) to 7 (Sunday) and stores
// them as the schema's sorted comma list.
func checkBlockGroupDays(raw json.RawMessage) (json.RawMessage, string) {
	var days []int
	if json.Unmarshal(raw, &days) != nil || days == nil {
		return nil, "scheduleDays must be a list of ISO weekdays 1 (Monday) to 7 (Sunday)"
	}
	var set []string
	for _, d := range days {
		if d < 1 || d > 7 {
			return nil, "scheduleDays must be a list of ISO weekdays 1 (Monday) to 7 (Sunday)"
		}
		if s := strconv.Itoa(d); !slices.Contains(set, s) {
			set = append(set, s)
		}
	}
	slices.Sort(set)
	return json.RawMessage(opsync.QuoteJSON(strings.Join(set, ","))), ""
}

func checkBlockGroupClock(name string) func(json.RawMessage) (json.RawMessage, string) {
	return func(raw json.RawMessage) (json.RawMessage, string) {
		var v string
		if json.Unmarshal(raw, &v) != nil || frames.Clock(v) < 0 {
			return nil, name + ` must be a time "HH:MM" between 00:00 and 23:59`
		}
		return json.RawMessage(opsync.QuoteJSON(v)), ""
	}
}

func checkBlockGroupMinutes(raw json.RawMessage) (json.RawMessage, string) {
	var n int
	if json.Unmarshal(raw, &n) != nil || n < 1 || n > maxBlockGroupMinutes {
		return nil, fmt.Sprintf("dailyLimitMinutes must be a whole number from 1 to %d", maxBlockGroupMinutes)
	}
	return json.RawMessage(strconv.Itoa(n)), ""
}

func checkBlockGroupPosition(raw json.RawMessage) (json.RawMessage, string) {
	var p float64
	if json.Unmarshal(raw, &p) != nil {
		return nil, "position must be a number"
	}
	return raw, ""
}

// blockGroupDTO is a group as REST shows it.
func blockGroupDTO(e opsync.Entity) map[string]any {
	domains := []string{}
	_ = json.Unmarshal(e["domains"], &domains)
	if domains == nil {
		domains = []string{}
	}
	days := []int{}
	for p := range strings.SplitSeq(e.String("schedule_days"), ",") {
		if n, err := strconv.Atoi(p); err == nil {
			days = append(days, n)
		}
	}
	// Never null: a create sets it and a patch accepts 1–1440 only.
	minutes := int(e.Number("daily_limit_minutes"))
	return map[string]any{
		"id": e.String("id"), "name": e.String("name"), "domains": domains,
		"enabled": e.Bool("enabled"), "blockInFocus": e.Bool("block_in_focus"),
		"blockOnSchedule": e.Bool("block_on_schedule"), "dailyLimitOn": e.Bool("daily_limit_on"),
		"scheduleDays": days, "scheduleFrom": e.String("schedule_from"), "scheduleTo": e.String("schedule_to"),
		"dailyLimitMinutes": minutes, "position": e.Number("position"),
		"createdAt": int64(e.Number("created_at")), "updatedAt": int64(e.Number("updated_at")),
	}
}

// liveBlockGroups are the live groups by position, then by creation.
func liveBlockGroups(list []opsync.Entity) []opsync.Entity {
	out := make([]opsync.Entity, 0, len(list))
	for _, e := range list {
		if !e.Deleted() {
			out = append(out, e)
		}
	}
	slices.SortStableFunc(out, func(a, b opsync.Entity) int {
		if pa, pb := a.Number("position"), b.Number("position"); pa != pb {
			if pa < pb {
				return -1
			}
			return 1
		}
		return int(a.Number("created_at") - b.Number("created_at"))
	})
	return out
}

func (s *Server) handleListBlockGroups(w http.ResponseWriter, r *http.Request) {
	list, err := s.sync.List(r.Context(), userFrom(r.Context()).ID, "block_group", false)
	if err != nil {
		s.internal(w, err)
		return
	}
	out := []map[string]any{}
	for _, e := range liveBlockGroups(list) {
		out = append(out, blockGroupDTO(e))
	}
	writeJSON(w, http.StatusOK, map[string]any{"blockGroups": out})
}

func (s *Server) handleGetBlockGroup(w http.ResponseWriter, r *http.Request) {
	if e, ok := s.liveEntity(w, r, "block_group", "block group not found"); ok {
		writeJSON(w, http.StatusOK, blockGroupDTO(e))
	}
}

func (s *Server) handleCreateBlockGroup(w http.ResponseWriter, r *http.Request) {
	var b blockGroupBody
	if err := readJSON(r, &b); err != nil {
		badBody(w, err)
		return
	}
	ctx := r.Context()
	uid := userFrom(ctx).ID
	id := ids.New()
	key, keyed, handled := idempotencyKey(w, r)
	if handled {
		return
	}
	if keyed {
		id = s.idemEntityID(uid, blockGroupsCollection, key)
		prev, err := s.sync.Get(ctx, uid, "block_group", id)
		if err != nil {
			s.internal(w, err)
			return
		}
		if prev != nil {
			w.Header().Set(ReplayedHeader, "true")
			writeJSON(w, http.StatusOK, blockGroupDTO(prev))
			return
		}
	}
	if b.Name == nil {
		blockGroupInvalid(w, "name", "name is required")
		return
	}
	body, field, msg := blockGroupOps(b)
	if msg != "" {
		blockGroupInvalid(w, field, msg)
		return
	}
	all, err := s.sync.List(ctx, uid, "block_group", false)
	if err != nil {
		s.internal(w, err)
		return
	}
	live := liveBlockGroups(all)
	if len(live) >= maxBlockGroups {
		writeError(w, http.StatusUnprocessableEntity, "limit_reached", fmt.Sprintf("at most %d block groups per account", maxBlockGroups))
		return
	}
	position := 1.0
	if n := len(live); n > 0 {
		position = max(live[n-1].Number("position"), 0) + 1
	}
	now := strconv.FormatInt(s.now().UnixMilli(), 10)
	defaults := map[string]string{"domains": `[]`, "enabled": `true`, "block_in_focus": `false`, "block_on_schedule": `false`,
		"daily_limit_on": `false`, "schedule_days": `"1,2,3,4,5"`, "schedule_from": `"09:00"`, "schedule_to": `"17:00"`,
		"daily_limit_minutes": `30`, "position": strconv.FormatFloat(position, 'f', -1, 64)}
	for f, v := range defaults {
		if _, has := body[f]; !has {
			body[f] = json.RawMessage(v)
		}
	}
	body["created_at"], body["updated_at"], body["deleted_at"] = json.RawMessage(now), json.RawMessage(now), json.RawMessage(`null`)
	if !checkBlockGroupWindow(w, body, nil) {
		return
	}
	s.writeBlockGroup(w, r, id, body, http.StatusCreated)
}

func (s *Server) handlePatchBlockGroup(w http.ResponseWriter, r *http.Request) {
	var b blockGroupBody
	if err := readJSON(r, &b); err != nil {
		badBody(w, err)
		return
	}
	body, field, msg := blockGroupOps(b)
	if msg != "" {
		blockGroupInvalid(w, field, msg)
		return
	}
	if len(body) == 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "no fields to update")
		return
	}
	existing, ok := s.liveEntity(w, r, "block_group", "block group not found")
	if !ok || !checkBlockGroupWindow(w, body, existing) {
		return
	}
	body["updated_at"] = json.RawMessage(strconv.FormatInt(s.now().UnixMilli(), 10))
	s.writeBlockGroup(w, r, r.PathValue("id"), body, http.StatusOK)
}

func (s *Server) handleDeleteBlockGroup(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.liveEntity(w, r, "block_group", "block group not found"); !ok {
		return
	}
	now := json.RawMessage(strconv.FormatInt(s.now().UnixMilli(), 10))
	s.writeBlockGroup(w, r, r.PathValue("id"), map[string]json.RawMessage{"deleted_at": now, "updated_at": now}, http.StatusNoContent)
}

// checkBlockGroupWindow refuses a schedule that starts when it ends, checked
// on the merged group (existing is nil on create). A start after the end is a
// window past midnight, as the old dashboard allowed.
func checkBlockGroupWindow(w http.ResponseWriter, body map[string]json.RawMessage, existing opsync.Entity) bool {
	get := func(f string) string {
		if raw, has := body[f]; has {
			return opsync.StringOf(raw)
		}
		return existing.String(f)
	}
	if get("schedule_from") == get("schedule_to") {
		field := "scheduleTo"
		if _, has := body["schedule_to"]; !has {
			field = "scheduleFrom"
		}
		blockGroupInvalid(w, field, "scheduleFrom and scheduleTo must differ (a start after the end runs past midnight)")
		return false
	}
	return true
}

// writeBlockGroup applies a group's fields as one strict batch and answers with the group.
func (s *Server) writeBlockGroup(w http.ResponseWriter, r *http.Request, id string, body map[string]json.RawMessage, status int) {
	uid := userFrom(r.Context()).ID
	if _, ok := s.applyREST(w, r.Context(), uid, fieldOps("block_group", id, body, s.opTS()), "", collectionRefusals); !ok {
		return
	}
	if status == http.StatusNoContent {
		w.WriteHeader(status)
		return
	}
	e, err := s.sync.Get(r.Context(), uid, "block_group", id)
	if err != nil {
		s.internal(w, err)
		return
	}
	writeJSON(w, status, blockGroupDTO(e))
}

func blockGroupInvalid(w http.ResponseWriter, field, msg string) {
	writeErrorWith(w, http.StatusBadRequest, "invalid_input", msg, map[string]any{"field": field})
}
