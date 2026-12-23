package agenttools

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/OpenTodoApp/opentodo/internal/closedlist"
	"github.com/OpenTodoApp/opentodo/internal/digest"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// get_settings and update_settings (fork change hupo-assistant-settings): the
// account's synced preferences (user_prefs) only. Sign-in, email, tokens,
// backups, sharing and encryption live elsewhere, and nothing here reads them.

// settingWrite is a setting an assistant may change: the values the app's own
// Settings screen saves, and how a stored value the app cannot use reads.
type settingWrite struct {
	name  string
	def   any
	prop  map[string]any
	allow func(v any) bool
	want  string
}

func choice(name, def, desc string, values ...string) settingWrite {
	return settingWrite{name: name, def: def, want: "must be one of " + strings.Join(values, ", "),
		prop:  map[string]any{"type": "string", "enum": values, "description": desc},
		allow: func(v any) bool { s, ok := v.(string); return ok && slices.Contains(values, s) }}
}

// writableSettings is the short list update_settings starts with.
var writableSettings = []settingWrite{
	{name: "today_limit", def: 0, want: fmt.Sprintf("must be a whole number from 0 (off) to %d", closedlist.Max),
		prop: map[string]any{"type": "integer", "minimum": 0, "maximum": closedlist.Max, "description": "How many tasks Today holds; 0 is off."},
		allow: func(v any) bool {
			n, ok := v.(float64)
			return ok && (n == 0 || closedlist.ReadLimit(n) > 0)
		}},
	// The app offers whole hours and reads any minute (a newer client may store
	// 03:30), so both are taken: what get_settings returns can be written back.
	{name: "day_start", def: "00:00", want: "must be a time from 00:00 to 06:00 (HH:MM)",
		prop:  map[string]any{"type": "string", "pattern": "^0[0-6]:[0-5][0-9]$", "description": "When a new day begins, HH:MM from 00:00 (midnight) to 06:00; the app offers whole hours."},
		allow: func(v any) bool { t, ok := v.(string); return ok && (t == "00:00" || digest.DayStart(t) > 0) }},
	choice("week_start", "system", "The first day of the week; system follows the device.", "system", "mon", "sun", "sat"),
	choice("time_format", "system", "12-hour or 24-hour times; system follows the device.", "system", "12h", "24h"),
}

// readableSettings are the other preferences a person sets in the app.
var readableSettings = []string{
	"add_position", "bento_order", "billing", "briefing", "complete_subtasks", "completion_sound", "daily_notes", "date_format", "day_parts",
	"deadline_dates", "density", "energy", "focus_alert", "focus_auto_start", "focus_break_after_minutes", "focus_flow_ratio", "focus_long_break_every",
	"focus_long_break_minutes", "focus_mode", "focus_noise", "focus_presets", "focus_short_break_minutes", "focus_sound", "focus_style",
	"focus_work_minutes", "formatting_toggle", "full_titles", "goals", "habits", "haptics", "inbox_group_by", "inbox_hidden_props", "inbox_row_layout",
	"inbox_sort_by", "inbox_sort_dir", "inbox_undated", "language", "maps", "method_mode", "notes_per_day", "objectives", "priority_circle_style",
	"quick_filters", "reminder_default_dated", "reminder_default_timed", "reminder_sound", "routines_hide_successes", "row_click", "row_detail",
	"row_layout", "sidebar_counts", "task_open", "theme_accent", "theme_accent_custom", "theme_dark", "theme_light", "theme_mode", "time_sectors",
	"today_assignees", "today_done", "today_events", "today_group_by", "today_hidden_props", "today_row_layout", "today_sort_by", "today_sort_dir",
	"today_subtasks", "unlinked_mentions", "upcoming_events", "upcoming_hidden_props", "upcoming_later", "upcoming_row_layout", "upcoming_sort_by",
	"upcoming_sort_dir", "upcoming_subtasks", "upcoming_today",
}

func init() {
	register(tool{
		def: readDef("get_settings", "Get settings",
			"Read the user's app settings, such as today_limit (0 is off), day_start, week_start, time_format, language and theme. An empty value is the app's default. "+
				"writable names those update_settings can change. Sign-in, email, tokens, backups, sharing and encryption are never included.",
			object(nil, map[string]any{})),
		read: (*Registry).getSettings,
	})
}

// value is the setting as the app reads the stored row.
func (s settingWrite) value(prefs opsync.Entity) any {
	var v any
	if json.Unmarshal(prefs[s.name], &v) != nil {
		return s.def
	}
	if !s.allow(v) {
		return s.def
	}
	if n, ok := v.(float64); ok {
		return int(n)
	}
	return v
}

func (r *Registry) getSettings(ctx context.Context, userID string, a args) (map[string]any, error) {
	if err := a.only(""); err != nil {
		return nil, err
	}
	prefs, err := r.get(ctx, userID, "user_prefs", "me")
	if err != nil {
		return nil, err
	}
	out, writable := map[string]any{}, []string{}
	for _, s := range writableSettings {
		out[s.name] = s.value(prefs)
		writable = append(writable, s.name)
	}
	for _, name := range readableSettings {
		v, ok := prefs[name]
		if !ok {
			v = json.RawMessage(opsync.Schema["user_prefs"][name].Default)
		}
		out[name] = v
	}
	return map[string]any{"settings": out, "writable": writable, "server_time": r.serverTime()}, nil
}
