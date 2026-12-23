package agenttools

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
)

// update_settings (fork change hupo-assistant-settings); the list of settings
// it may change is in read_hupo_settings.go.

func init() {
	register(tool{def: func(Caller) Definition {
		props := map[string]any{}
		for _, s := range writableSettings {
			props[s.name] = s.prop
		}
		return writeDef("update_settings", "Update settings",
			"Change the user's app settings, on every device: only today_limit, day_start, week_start and time_format. Any other setting is refused by name and nothing is changed. "+
				"The result gives each setting's previous value; write it back to undo.",
			object(nil, props), false, true, nil, false)
	}, plan: (*Registry).planUpdateSettings})
}

func (r *Registry) planUpdateSettings(ctx context.Context, c Caller, a args, overlay ChangeSet) (Plan, error) {
	allowed := []string{}
	for _, s := range writableSettings {
		allowed = append(allowed, s.name)
	}
	refused := []string{}
	for name := range a {
		if !slices.Contains(allowed, name) {
			refused = append(refused, name)
		}
	}
	if len(refused) > 0 {
		slices.Sort(refused)
		return Plan{}, &ToolError{Code: "setting_not_allowed",
			Message: strings.Join(refused, ", ") + ": an assistant cannot change this; only " + strings.Join(allowed, ", ") + " can be changed here, the rest in the app's Settings; nothing was changed",
			Data:    map[string]any{"settings": refused, "allowed": allowed}}
	}
	if len(a) == 0 {
		return Plan{}, argErr("give at least one of " + strings.Join(allowed, ", "))
	}
	prefs, err := r.get(ctx, c.UserID, "user_prefs", "me")
	if err != nil {
		return Plan{}, err
	}
	for _, ch := range overlay {
		if ch.Entity == "user_prefs" && ch.EntityID == "me" {
			prefs = merge(prefs, ch.Patch)
		}
	}
	patch := map[string]json.RawMessage{}
	items := []map[string]any{}
	for _, s := range writableSettings {
		rawValue, ok := a[s.name]
		if !ok {
			continue
		}
		var v any
		if json.Unmarshal(rawValue, &v) != nil || !s.allow(v) {
			return Plan{}, toolErr("invalid_input", s.name+": "+s.want+"; nothing was changed")
		}
		before, status := s.value(prefs), "unchanged"
		if n, ok := v.(float64); ok {
			v = int(n)
		}
		if v != before {
			patch[s.name], status = raw(v), "updated"
		}
		items = append(items, map[string]any{"setting": s.name, "value": v, "previous": before, "status": status})
	}
	if len(patch) == 0 {
		return Plan{Result: result("update_settings", items, 0)}, nil
	}
	if err := checkPatch("", "user_prefs", "me", patch); err != nil {
		return Plan{}, err
	}
	cs := ChangeSet{{Entity: "user_prefs", EntityID: "me", Patch: patch, Base: base(prefs, patch)}}
	out := result("update_settings", items, 1)
	out["undo"] = "Write each setting's previous value back with update_settings."
	return Plan{Result: out, Changes: cs, Count: 1}, nil
}
