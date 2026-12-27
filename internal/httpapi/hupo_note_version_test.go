package httpapi

import (
	"strings"
	"testing"
)

// TestAgentRestRewriteNeedsVersion (fork change hupo-note-writes): an agent
// token's PATCH of a whole note needs If-Match with the version it read; a
// person's does not.
func TestAgentRestRewriteNeedsVersion(t *testing.T) {
	e, _, secret, c := agentReady(t)
	for _, kind := range []string{"tasks", "projects"} {
		name := map[string]string{"tasks": "title", "projects": "name"}[kind]
		resp, out := e.do("POST", "/api/v1/"+kind, map[string]any{name: "Fence", "description": "first"})
		e.mustStatus(resp, 201, out)
		path := "/api/v1/" + kind + "/" + out["id"].(string)
		old := out["body_version"].(string)
		patch := func(text, version string) (int, map[string]any) {
			h := bearer(secret)
			if version != "" {
				h = append(h, "If-Match", `"`+version+`"`)
			}
			resp, out := c.do("PATCH", path, map[string]any{"description": text}, h...)
			return resp.StatusCode, out
		}
		if st, out := patch("assistant", ""); st != 400 || !strings.Contains(out["error"].(map[string]any)["message"].(string), "If-Match") {
			t.Fatalf("%s missing: %d %v", kind, st, out)
		}
		// The person's own write names no version.
		resp, out = e.do("PATCH", path, map[string]any{"description": "typed"})
		e.mustStatus(resp, 200, out)
		if st, out := patch("assistant", old); st != 409 || errCode(out) != "body_changed" {
			t.Fatalf("%s old: %d %v", kind, st, out)
		}
		_, out = e.do("GET", path, nil)
		if out["description"] != "typed" {
			t.Fatalf("%s: %v", kind, out["description"])
		}
		if st, out := patch("assistant", out["body_version"].(string)); st != 200 || out["description"] != "assistant" {
			t.Fatalf("%s current: %d %v", kind, st, out)
		}
	}
}

// A project read carries the text no device merged yet, as tasks and notes do,
// and it survives an export.
func TestProjectReadCarriesAppends(t *testing.T) {
	e, _, secret, c := agentReady(t)
	resp, out := e.do("POST", "/api/v1/projects", map[string]any{"name": "Fence", "description": "first"})
	e.mustStatus(resp, 201, out)
	id := out["id"].(string)
	c.mustTool(secret, "update_project", map[string]any{"id": id, "append_description": "added line", "append_id": "a1"})
	_, out = e.do("GET", "/api/v1/projects/"+id, nil)
	check := func(p map[string]any) {
		t.Helper()
		list, _ := p["appends"].([]any)
		if len(list) != 1 || list[0].(map[string]any)["text"] != "added line" || p["description"] != "first" || p["appends.a1"] != nil {
			t.Fatalf("project = %v", p)
		}
	}
	check(out)
	// What was read can be sent back.
	resp, out = e.do("PATCH", "/api/v1/projects/"+id, map[string]any{"name": "Fence 2", "appends": out["appends"]})
	e.mustStatus(resp, 200, out)
	_, doc := e.do("GET", "/api/v1/export", nil)
	for _, p := range doc["projects"].([]any) {
		if p.(map[string]any)["id"] == id {
			check(p.(map[string]any))
			return
		}
	}
	t.Fatal("the project is not in the export")
}
