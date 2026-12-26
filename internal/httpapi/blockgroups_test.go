package httpapi

// Hupomnemata only: site block groups (change hupo-site-block-groups).

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/web"
)

func bgError(out map[string]any) (string, any) {
	eo, _ := out["error"].(map[string]any)
	return errCode(out), eo["field"]
}

func TestBlockGroupsCreateDefaultsAndKey(t *testing.T) {
	e := ownerEnv(t)
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "  News  "})
	e.mustStatus(resp, 201, out)
	got, _ := json.Marshal(map[string]any{"name": out["name"], "domains": out["domains"], "enabled": out["enabled"],
		"blockInFocus": out["blockInFocus"], "blockOnSchedule": out["blockOnSchedule"], "dailyLimitOn": out["dailyLimitOn"],
		"scheduleDays": out["scheduleDays"], "scheduleFrom": out["scheduleFrom"], "scheduleTo": out["scheduleTo"],
		"dailyLimitMinutes": out["dailyLimitMinutes"], "position": out["position"]})
	want := `{"blockInFocus":false,"blockOnSchedule":false,"dailyLimitMinutes":30,"dailyLimitOn":false,"domains":[],"enabled":true,"name":"News","position":1,"scheduleDays":[1,2,3,4,5],"scheduleFrom":"09:00","scheduleTo":"17:00"}`
	if string(got) != want {
		t.Fatalf("created %s", got)
	}
	if out["createdAt"] == float64(0) || out["updatedAt"] != out["createdAt"] {
		t.Fatalf("stamps %v", out)
	}

	key := []string{"Idempotency-Key", "hupo-bg-0b6a3c1e-1111-4222-8333-944455556666"}
	body := map[string]any{"name": "Social", "domains": []string{"X.com ", "x.com", "www.News.com"}, "blockInFocus": true}
	resp, first := e.do("POST", "/api/v1/block-groups", body, key...)
	e.mustStatus(resp, 201, first)
	if d, _ := json.Marshal(first["domains"]); string(d) != `["x.com","www.news.com"]` || first["position"] != float64(2) {
		t.Fatalf("keyed create %v", first)
	}
	resp, again := e.do("POST", "/api/v1/block-groups", body, key...)
	e.mustStatus(resp, 200, again)
	if again["id"] != first["id"] || resp.Header.Get("Idempotent-Replayed") != "true" {
		t.Fatalf("replay %v %v", resp.Header, again)
	}
	resp, out = e.do("GET", "/api/v1/block-groups", nil)
	e.mustStatus(resp, 200, out)
	if list := out["blockGroups"].([]any); len(list) != 2 || list[1].(map[string]any)["id"] != first["id"] {
		t.Fatalf("list %v", out)
	}
}

func TestBlockGroupsValidation(t *testing.T) {
	e := ownerEnv(t)
	long := strings.Repeat("n", 81)
	many := make([]string, 201)
	for i := range many {
		many[i] = fmt.Sprintf("s%d.com", i)
	}
	before := countOps(t, e)
	for _, c := range []struct {
		body  map[string]any
		field string
	}{
		{map[string]any{}, "name"},
		{map[string]any{"name": "   "}, "name"},
		{map[string]any{"name": long}, "name"},
		{map[string]any{"name": "x", "domains": []string{"x"}}, "domains"},
		{map[string]any{"name": "x", "domains": []string{"a..b"}}, "domains"},
		{map[string]any{"name": "x", "domains": []string{"-a.com"}}, "domains"},
		{map[string]any{"name": "x", "domains": []string{"HTTP://x.com"}}, "domains"},
		{map[string]any{"name": "x", "domains": []string{"x.com/path"}}, "domains"},
		{map[string]any{"name": "x", "domains": many}, "domains"},
		{map[string]any{"name": "x", "scheduleDays": []int{0, 1}}, "scheduleDays"},
		{map[string]any{"name": "x", "scheduleDays": []int{8}}, "scheduleDays"},
		{map[string]any{"name": "x", "scheduleFrom": "25:00"}, "scheduleFrom"},
		{map[string]any{"name": "x", "scheduleTo": "9:5"}, "scheduleTo"},
		{map[string]any{"name": "x", "scheduleFrom": "10:00", "scheduleTo": "10:00"}, "scheduleTo"},
		{map[string]any{"name": "x", "dailyLimitMinutes": 0}, "dailyLimitMinutes"},
		{map[string]any{"name": "x", "dailyLimitMinutes": 1441}, "dailyLimitMinutes"},
		{map[string]any{"name": "x", "enabled": "yes"}, "enabled"},
	} {
		resp, out := e.do("POST", "/api/v1/block-groups", c.body)
		if code, field := bgError(out); resp.StatusCode != 400 || code != "invalid_input" || field != c.field {
			t.Fatalf("%v: %d %v", c.body, resp.StatusCode, out)
		}
	}
	if after := countOps(t, e); after != before {
		t.Fatalf("ops changed: %d → %d", before, after)
	}
	// Accepted edges: 80 characters, 200 sites, a leading www. kept, an
	// overnight window, weekdays sorted and deduplicated, 1 and 1440 minutes.
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": long[:80], "domains": append(many[:199], "www.x.com"),
		"scheduleDays": []int{7, 1, 1}, "scheduleFrom": "22:00", "scheduleTo": "06:00", "dailyLimitMinutes": 1440})
	e.mustStatus(resp, 201, out)
	if d, _ := json.Marshal(out["scheduleDays"]); string(d) != "[1,7]" || len(out["domains"].([]any)) != 200 || out["domains"].([]any)[199] != "www.x.com" {
		t.Fatalf("edges %v", out)
	}
	// A PATCH is checked against the merged group.
	id := out["id"].(string)
	resp, out = e.do("PATCH", "/api/v1/block-groups/"+id, map[string]any{"scheduleTo": "22:00"})
	if code, field := bgError(out); resp.StatusCode != 400 || code != "invalid_input" || field != "scheduleTo" {
		t.Fatalf("merged patch: %d %v", resp.StatusCode, out)
	}
	resp, out = e.do("PATCH", "/api/v1/block-groups/"+id, map[string]any{"dailyLimitMinutes": 1})
	e.mustStatus(resp, 200, out)
}

func TestBlockGroupsLimit(t *testing.T) {
	e := ownerEnv(t)
	for i := range 50 {
		resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": fmt.Sprint("G", i)})
		e.mustStatus(resp, 201, out)
	}
	before := countOps(t, e)
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "One more"})
	if resp.StatusCode != 422 || errCode(out) != "limit_reached" {
		t.Fatalf("51st: %d %v", resp.StatusCode, out)
	}
	if after := countOps(t, e); after != before {
		t.Fatalf("ops changed: %d → %d", before, after)
	}
}

func TestBlockGroupsOtherAccount(t *testing.T) {
	e := ownerEnv(t)
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "Mine", "domains": []string{"x.com"}})
	e.mustStatus(resp, 201, out)
	id := out["id"].(string)
	b, _ := e.member("b@example.com", "203.0.113.77")
	for _, m := range []string{"GET", "PATCH", "DELETE"} {
		resp, out = b.do(m, "/api/v1/block-groups/"+id, map[string]any{"name": "Theirs"})
		if resp.StatusCode != 404 || errCode(out) != "not_found" {
			t.Fatalf("B %s: %d %v", m, resp.StatusCode, out)
		}
	}
	resp, out = b.do("GET", "/api/v1/block-groups", nil)
	b.mustStatus(resp, 200, out)
	if len(out["blockGroups"].([]any)) != 0 {
		t.Fatalf("B lists %v", out)
	}
	resp, out = e.do("GET", "/api/v1/block-groups/"+id, nil)
	e.mustStatus(resp, 200, out)
	if out["name"] != "Mine" {
		t.Fatalf("A's group changed: %v", out)
	}
}

func TestBlockGroupsAuthAndScopes(t *testing.T) {
	e := ownerEnv(t)
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "Admin"})
	e.mustStatus(resp, 201, out)
	id := out["id"].(string)
	anon := e.bearerClient()
	for _, rt := range [][2]string{{"GET", "/api/v1/block-groups"}, {"POST", "/api/v1/block-groups"}, {"GET", "/api/v1/block-groups/" + id},
		{"PATCH", "/api/v1/block-groups/" + id}, {"DELETE", "/api/v1/block-groups/" + id}} {
		resp, out = anon.do(rt[0], rt[1], map[string]any{"name": "Nope"})
		if resp.StatusCode != 401 || errCode(out) != "unauthorized" {
			t.Fatalf("anonymous %s %s: %d %v", rt[0], rt[1], resp.StatusCode, out)
		}
	}
	read := e.token("read")
	before := countOps(t, e)
	resp, out = anon.do("GET", "/api/v1/block-groups", nil, bearer(read)...)
	anon.mustStatus(resp, 200, out)
	resp, out = anon.do("GET", "/api/v1/block-groups/"+id, nil, bearer(read)...)
	anon.mustStatus(resp, 200, out)
	for _, rt := range [][2]string{{"POST", "/api/v1/block-groups"}, {"PATCH", "/api/v1/block-groups/" + id}, {"DELETE", "/api/v1/block-groups/" + id}} {
		resp, out = anon.do(rt[0], rt[1], map[string]any{"name": "Nope"}, bearer(read)...)
		if resp.StatusCode != 403 || errCode(out) != "insufficient_scope" {
			t.Fatalf("read token %s %s: %d %v", rt[0], rt[1], resp.StatusCode, out)
		}
	}
	if after := countOps(t, e); after != before {
		t.Fatalf("ops changed: %d → %d", before, after)
	}
}

func TestBlockGroupsPatchOneField(t *testing.T) {
	e := ownerEnv(t)
	resp, created := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "News", "domains": []string{"news.com"},
		"blockOnSchedule": true, "scheduleDays": []int{6, 7}, "scheduleFrom": "20:00", "scheduleTo": "23:00", "dailyLimitOn": true, "dailyLimitMinutes": 15})
	e.mustStatus(resp, 201, created)
	id := created["id"].(string)
	time.Sleep(2 * time.Millisecond)
	resp, patched := e.do("PATCH", "/api/v1/block-groups/"+id, map[string]any{"enabled": false})
	e.mustStatus(resp, 200, patched)
	if patched["enabled"] != false || patched["updatedAt"] == created["updatedAt"] {
		t.Fatalf("patched %v", patched)
	}
	for k, v := range created {
		if k == "enabled" || k == "updatedAt" {
			continue
		}
		a, _ := json.Marshal(v)
		b, _ := json.Marshal(patched[k])
		if string(a) != string(b) {
			t.Fatalf("%s changed: %s → %s", k, a, b)
		}
	}
	resp, out := e.do("PATCH", "/api/v1/block-groups/"+id, map[string]any{})
	if resp.StatusCode != 400 {
		t.Fatalf("empty patch: %d %v", resp.StatusCode, out)
	}
}

func TestBlockGroupsDelete(t *testing.T) {
	e := ownerEnv(t)
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "Gone"})
	e.mustStatus(resp, 201, out)
	gone := out["id"].(string)
	resp, out = e.do("POST", "/api/v1/block-groups", map[string]any{"name": "Kept"})
	e.mustStatus(resp, 201, out)
	resp, out = e.do("DELETE", "/api/v1/block-groups/"+gone, nil)
	e.mustStatus(resp, 204, out)
	for _, m := range []string{"GET", "PATCH", "DELETE"} {
		resp, out = e.do(m, "/api/v1/block-groups/"+gone, map[string]any{"name": "Back"})
		if resp.StatusCode != 404 || errCode(out) != "not_found" {
			t.Fatalf("%s deleted: %d %v", m, resp.StatusCode, out)
		}
	}
	resp, out = e.do("GET", "/api/v1/block-groups", nil)
	e.mustStatus(resp, 200, out)
	if list := out["blockGroups"].([]any); len(list) != 1 || list[0].(map[string]any)["name"] != "Kept" {
		t.Fatalf("list %v", out)
	}
	// The export carries the deleted group as a tombstone, like frames.
	resp, out = e.do("GET", "/api/v1/export", nil)
	e.mustStatus(resp, 200, out)
	deleted := map[string]bool{}
	for _, g := range out["block-groups"].([]any) {
		m := g.(map[string]any)
		deleted[m["name"].(string)] = m["deleted_at"] != nil
	}
	if len(deleted) != 2 || !deleted["Gone"] || deleted["Kept"] {
		t.Fatalf("export block-groups %v", out["block-groups"])
	}
}

// The generic /api/v1/{collection} routes match "block-groups" too (it is in
// sync.Plural for the export); every one of them must reach the dedicated
// handler, which checks what it writes.
func TestBlockGroupsGenericRoutesShadowed(t *testing.T) {
	e := ownerEnv(t)
	before := countOps(t, e)
	resp, out := e.do("POST", "/api/v1/block-groups", map[string]any{"name": "x", "domains": []string{"not a domain"}, "title": "generic"})
	if code, field := bgError(out); resp.StatusCode != 400 || field != "domains" && code != "bad_request" {
		t.Fatalf("POST: %d %v", resp.StatusCode, out)
	}
	resp, out = e.do("POST", "/api/v1/block-groups", map[string]any{"name": "x", "domains": []string{"not a domain"}})
	if code, field := bgError(out); resp.StatusCode != 400 || code != "invalid_input" || field != "domains" {
		t.Fatalf("POST: %d %v", resp.StatusCode, out)
	}
	if after := countOps(t, e); after != before {
		t.Fatalf("ops changed: %d → %d", before, after)
	}
	resp, out = e.do("POST", "/api/v1/block-groups", map[string]any{"name": "Kept", "scheduleDays": []int{7}})
	e.mustStatus(resp, 201, out)
	id := out["id"].(string)
	if d, _ := json.Marshal(out["scheduleDays"]); string(d) != "[7]" || out["schedule_days"] != nil {
		t.Fatalf("create answered the generic shape: %v", out)
	}
	resp, out = e.do("GET", "/api/v1/block-groups/"+id, nil)
	e.mustStatus(resp, 200, out)
	if _, camel := out["blockInFocus"]; !camel {
		t.Fatalf("GET answered the generic shape: %v", out)
	}
	resp, out = e.do("PATCH", "/api/v1/block-groups/"+id, map[string]any{"scheduleFrom": "25:00"})
	if code, field := bgError(out); resp.StatusCode != 400 || code != "invalid_input" || field != "scheduleFrom" {
		t.Fatalf("PATCH: %d %v", resp.StatusCode, out)
	}
	resp, out = e.do("PATCH", "/api/v1/block-groups/"+id, map[string]any{"schedule_from": "10:00"})
	if resp.StatusCode != 400 {
		t.Fatalf("PATCH with an op field name: %d %v", resp.StatusCode, out)
	}
	resp, out = e.do("DELETE", "/api/v1/block-groups/"+id, nil)
	e.mustStatus(resp, 204, out)
	resp, out = e.do("GET", "/api/v1/block-groups?include_deleted=true", nil)
	e.mustStatus(resp, 200, out)
	if list, ok := out["blockGroups"].([]any); !ok || len(list) != 0 {
		t.Fatalf("list: %v", out)
	}
	resp, out = e.do("DELETE", "/api/v1/block-groups/"+id, nil)
	if resp.StatusCode != 404 || out["error"].(map[string]any)["message"] != "block group not found" {
		t.Fatalf("DELETE again: %d %v", resp.StatusCode, out)
	}
	// The op entity name is no collection.
	resp, out = e.do("GET", "/api/v1/block_groups", nil)
	if resp.StatusCode != 404 {
		t.Fatalf("block_groups: %d %v", resp.StatusCode, out)
	}
}

func TestBlockGroupsExportImport(t *testing.T) {
	a := ownerEnv(t)
	bodies := []map[string]any{
		{"name": "Focus", "domains": []string{"x.com", "news.com"}, "blockInFocus": true},
		{"name": "Evenings", "domains": []string{"video.com"}, "blockOnSchedule": true, "scheduleDays": []int{1, 3, 5}, "scheduleFrom": "22:00", "scheduleTo": "06:00", "dailyLimitOn": true, "dailyLimitMinutes": 45, "enabled": false},
		{"name": "Deleted"},
	}
	var created []map[string]any
	for _, b := range bodies {
		resp, out := a.do("POST", "/api/v1/block-groups", b)
		a.mustStatus(resp, 201, out)
		created = append(created, out)
	}
	resp, out := a.do("DELETE", "/api/v1/block-groups/"+created[2]["id"].(string), nil)
	a.mustStatus(resp, 204, out)
	resp, export := a.do("GET", "/api/v1/export", nil)
	a.mustStatus(resp, 200, export)
	if list, _ := export["block-groups"].([]any); len(list) != 3 {
		t.Fatalf("export block-groups %v", export["block-groups"])
	}
	file, _ := json.Marshal(export)

	b := newEnv(t, false)
	b.register("b@example.com")
	job := b.importAndWait("opentodo-export.json", file, nil)
	if job["status"] != "done" {
		t.Fatalf("job %v", job)
	}
	resp, out = b.do("GET", "/api/v1/block-groups", nil)
	b.mustStatus(resp, 200, out)
	list := out["blockGroups"].([]any)
	if len(list) != 2 {
		t.Fatalf("imported %v", out)
	}
	for i, g := range list {
		got := g.(map[string]any)
		for _, k := range []string{"id", "name", "domains", "enabled", "blockInFocus", "blockOnSchedule", "dailyLimitOn", "scheduleDays", "scheduleFrom", "scheduleTo", "dailyLimitMinutes", "position"} {
			x, _ := json.Marshal(created[i][k])
			y, _ := json.Marshal(got[k])
			if string(x) != string(y) {
				t.Fatalf("group %d %s: %s → %s", i, k, x, y)
			}
		}
	}
	// The tombstone comes back deleted: not readable, deleted in B's export.
	gone := created[2]["id"].(string)
	resp, out = b.do("GET", "/api/v1/block-groups/"+gone, nil)
	if resp.StatusCode != 404 {
		t.Fatalf("restored tombstone: %d %v", resp.StatusCode, out)
	}
	resp, out = b.do("GET", "/api/v1/export", nil)
	b.mustStatus(resp, 200, out)
	found := false
	for _, g := range out["block-groups"].([]any) {
		if m := g.(map[string]any); m["id"] == gone {
			found = m["deleted_at"] != nil
		}
	}
	if !found {
		t.Fatalf("B's export lacks the tombstone: %v", out["block-groups"])
	}
}

// The blocked page the menu bar sends a blocked tab to is a static file of the
// embedded web app: served without a session, no script, nothing from another
// origin. It needs a web build (`make web`), as every internal/web test does.
func TestBlockGroupsBlockedPage(t *testing.T) {
	srv := httptest.NewServer(web.Handler())
	defer srv.Close()
	resp, err := http.Get(srv.URL + "/hupo/blocked.html")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	page := string(body)
	if resp.StatusCode != 200 || !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/html") {
		t.Fatalf("blocked page: %d %s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	for _, want := range []string{"This site is blocked right now", `id="focus"`, `id="schedule"`, `id="limit"`, ".reason:target", `href="/"`} {
		if !strings.Contains(page, want) {
			t.Fatalf("blocked page lacks %q", want)
		}
	}
	if strings.Contains(strings.ToLower(page), "<script") || strings.Contains(page, "http") {
		t.Fatal("blocked page has a script or an outside URL")
	}
	resp, err = http.Get(srv.URL + "/hupo/hupomnemata-mark.svg")
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("mark: %d", resp.StatusCode)
	}
}
