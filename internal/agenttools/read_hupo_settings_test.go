package agenttools

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

func settings(f *fixture) map[string]any {
	b, _ := json.Marshal(f.mustCall(agent("u1"), "get_settings", nil)["settings"])
	var out map[string]any
	_ = json.Unmarshal(b, &out)
	return out
}

func TestUpdateAllowedSettings(t *testing.T) {
	f := newFixture(t)
	if s := settings(f); s["today_limit"] != 0.0 || s["day_start"] != "00:00" || s["week_start"] != "system" || s["time_format"] != "system" || s["language"] != "system" {
		t.Fatalf("defaults = %v", s)
	}
	out := f.mustCall(agent("u1"), "update_settings", map[string]any{"today_limit": 5, "day_start": "04:00", "week_start": "sun", "time_format": "24h"})
	if out["changed"] != 1 {
		t.Fatalf("out = %v", out)
	}
	if s := settings(f); s["today_limit"] != 5.0 || s["day_start"] != "04:00" || s["week_start"] != "sun" || s["time_format"] != "24h" {
		t.Fatalf("settings = %v", s)
	}
	if n, _ := f.reg.todayLimit(t.Context(), "u1"); n != 5 {
		t.Fatalf("Today reads a limit of %d", n)
	}
	var device string
	if err := f.db.QueryRow(`SELECT device FROM ops WHERE entity = 'user_prefs' AND field = 'today_limit'`).Scan(&device); err != nil || device != agent("u1").Device() {
		t.Fatalf("written by %q (%v)", device, err)
	}
	// Undo: the previous values the result gave.
	back := map[string]any{}
	for _, it := range out["results"].([]map[string]any) {
		back[it["setting"].(string)] = it["previous"]
	}
	f.mustCall(agent("u1"), "update_settings", back)
	if s := settings(f); s["today_limit"] != 0.0 || s["day_start"] != "00:00" || s["week_start"] != "system" || s["time_format"] != "system" {
		t.Fatalf("undone = %v", s)
	}
	if out := f.mustCall(agent("u1"), "update_settings", map[string]any{"today_limit": 0}); out["changed"] != 0 {
		t.Fatalf("unchanged = %v", out)
	}
}

func TestRefusedSettings(t *testing.T) {
	f := newFixture(t)
	for _, name := range []string{"theme_mode", "email", "password", "tokens", "backups", "e2ee", "away"} {
		_, err := f.call(agent("u1"), "update_settings", map[string]any{name: "x", "today_limit": 5})
		if toolCode(err) != "setting_not_allowed" || !strings.Contains(err.Error(), name) {
			t.Errorf("%s: %v", name, err)
		}
	}
	for name, bad := range map[string][]any{"today_limit": {21, -1, 2.5, "5", nil}, "day_start": {"07:00", "06:01", "4am", "4:00", ""}, "week_start": {"tue", ""}, "time_format": {"12", nil}} {
		for _, v := range bad {
			if _, err := f.call(agent("u1"), "update_settings", map[string]any{name: v}); toolCode(err) != "invalid_input" || !strings.Contains(err.Error(), name) {
				t.Errorf("%s = %v: %v", name, v, err)
			}
		}
	}
	if _, err := f.call(agent("u1"), "update_settings", nil); !isArgErr(err) {
		t.Errorf("nothing given: %v", err)
	}
	read := Caller{UserID: "u1", Scope: "read", OwnerAllowsWrites: true, UserAllowsWrites: true}
	if _, err := f.call(read, "update_settings", map[string]any{"today_limit": 5}); toolCode(err) != DeniedByScope {
		t.Errorf("read token: %v", err)
	}
	if n := f.opsOn("user_prefs"); n != 0 {
		t.Fatalf("refusals wrote %d ops", n)
	}
}

// A value another client stored that the app cannot use reads as the app reads it.
func TestSettingsReadAsTheAppReads(t *testing.T) {
	f := newFixture(t)
	f.put("u1", "user_prefs", "me", map[string]any{"today_limit": 99, "day_start": "03:30", "week_start": "tue", "quick_queries": "private words"})
	if s := settings(f); s["today_limit"] != 0.0 || s["day_start"] != "03:30" || s["week_start"] != "system" {
		t.Fatalf("settings = %v", s)
	}
	if b, _ := json.Marshal(f.mustCall(agent("u1"), "get_settings", nil)); strings.Contains(string(b), "private words") {
		t.Fatalf("get_settings returns written text: %s", b)
	}
}

// Every preference is either returned or left out here on purpose, so an
// upstream merge that adds one has to decide, and no text a person wrote goes out.
func TestEverySettingIsDecided(t *testing.T) {
	leftOut := []string{
		// Text the person wrote, encrypted on an encrypted account.
		"app_link_schemes", "billing_snippets", "priority_name_1", "priority_name_2", "priority_name_3", "priority_name_4", "quick_queries",
		// Not a setting: ids, orders, the app's own marks and running state.
		"all_workspaces_hidden", "away", "calendars_hidden", "daily_notes_project", "daily_notes_template", "favourites", "first_run", "focus_run", "routines_seen_at", "sidebar_destinations", "sidebar_order", "start_checklist",
		"tips", "today_manual_order", "welcome",
		// Came with OpenTodo 1.26 to 1.34: not offered to an assistant yet.
		"anytime_done", "anytime_subtasks", "apps", "assigned_done", "assigned_subtasks", "complete_parent", "energy_own",
		"habits_manual_order", "inbox_done", "panel_page", "people", "place_done", "someday_done", "someday_subtasks",
		"start_time_hold", "tab_bar", "task_fields", "today_view", "upcoming_done", "workspace_priority_names",
		"workspace_themes", "workspace_titles",
	}
	known := slices.Concat(readableSettings, leftOut)
	for _, s := range writableSettings {
		known = append(known, s.name)
	}
	var schema []string
	for name, spec := range opsync.Schema["user_prefs"] {
		schema = append(schema, name)
		if spec.Content && slices.Contains(readableSettings, name) {
			t.Errorf("%s holds text the person wrote", name)
		}
	}
	slices.Sort(known)
	slices.Sort(schema)
	if !reflect.DeepEqual(known, schema) {
		for _, n := range schema {
			if !slices.Contains(known, n) {
				t.Errorf("%s: return it from get_settings or leave it out here", n)
			}
		}
		for _, n := range known {
			if !slices.Contains(schema, n) {
				t.Errorf("%s is no preference", n)
			}
		}
	}
}

// Undo of a change from a value the app does not offer itself.
func TestUndoAnUnusualDayStart(t *testing.T) {
	f := newFixture(t)
	f.put("u1", "user_prefs", "me", map[string]any{"day_start": "03:30"})
	out := f.mustCall(agent("u1"), "update_settings", map[string]any{"day_start": "05:00"})
	previous := out["results"].([]map[string]any)[0]["previous"]
	if previous != "03:30" || settings(f)["day_start"] != "05:00" {
		t.Fatalf("out = %v", out)
	}
	f.mustCall(agent("u1"), "update_settings", map[string]any{"day_start": previous})
	if s := settings(f); s["day_start"] != "03:30" {
		t.Fatalf("undone = %v", s["day_start"])
	}
}
