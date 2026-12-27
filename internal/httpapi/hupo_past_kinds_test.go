package httpapi

import "testing"

// OpenSpec change sync-keeps-every-change: the exchange carries the past ops of
// named kinds, and an older app that asks for none gets the same answer as before.
func TestSyncPastKinds(t *testing.T) {
	e := newEnv(t, true)
	e.register("kinds@example.com")
	op := func(id, entity, field string, value any) map[string]any {
		return map[string]any{"id": id, "entity": entity, "entityId": entity + "-1", "field": field, "value": value, "ts": 1000, "device": "laptop"}
	}
	resp, out := e.do("POST", "/api/v1/sync", map[string]any{"device": "laptop", "cursor": 0, "ops": []any{
		op("o1", "task", "title", "Made up"), op("o2", "goal", "title", "Run 10 km")}})
	e.mustStatus(resp, 200, out)
	cursor := out["cursor"]

	resp, out = e.do("POST", "/api/v1/sync", map[string]any{"device": "phone", "cursor": cursor, "ops": []any{}})
	e.mustStatus(resp, 200, out)
	if _, there := out["pastKinds"]; there || len(out["ops"].([]any)) != 0 {
		t.Fatalf("older app: %v", out)
	}
	resp, out = e.do("POST", "/api/v1/sync", map[string]any{"device": "phone", "cursor": cursor, "ops": []any{},
		"pastKinds": map[string]any{"kinds": []string{"goal"}, "after": 0}})
	e.mustStatus(resp, 200, out)
	past := out["pastKinds"].(map[string]any)
	ops := past["ops"].([]any)
	if len(ops) != 1 || ops[0].(map[string]any)["entity"] != "goal" || past["more"] != false || len(out["ops"].([]any)) != 0 || out["cursor"] != cursor {
		t.Fatalf("updated app: %v", out)
	}
}
