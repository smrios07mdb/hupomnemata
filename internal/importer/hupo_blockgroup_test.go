package importer

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

// A site block group is plain text by design (hupo-site-block-groups), so an
// import whose content the device writes restores it whole, and a second import
// of the same file makes no double.
func TestBlockGroupDeviceContentImport(t *testing.T) {
	h := newHarness(t)
	file := `{"format":"opentodo-export","version":1,"block-groups":[{"id":"g1","name":"Evening sites","domains":["x.com"],"enabled":false,
		"block_on_schedule":true,"schedule_days":"1,3,5","schedule_from":"22:00","schedule_to":"06:00","position":2,"deleted_at":null}]}`
	for range 2 {
		job := h.run(file, Options{Content: ContentDevice})
		if job.Status != StatusDone || job.Totals.Error != 0 {
			t.Fatalf("job = %+v", job)
		}
		list := h.list("block_group", false)
		if len(list) != 1 {
			t.Fatalf("%d groups, want 1", len(list))
		}
		g := list[0]
		if g.String("name") != "Evening sites" || string(g["domains"]) != `["x.com"]` || g.Bool("enabled") || g.String("schedule_from") != "22:00" {
			t.Fatalf("group = %v", g)
		}
	}
}

// groupsFile is an own export holding these block groups.
func groupsFile(groups ...map[string]any) string {
	b, err := json.Marshal(map[string]any{"format": "opentodo-export", "version": 1, "block-groups": groups})
	if err != nil {
		panic(err)
	}
	return string(b)
}

func manyGroups(prefix string, n int) []map[string]any {
	out := make([]map[string]any, n)
	for i := range out {
		out[i] = map[string]any{"id": fmt.Sprintf("%s-%d", prefix, i), "name": "Group", "domains": []string{"x.com"}, "position": i + 1}
	}
	return out
}

func manySites(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("s%d.com", i)
	}
	return out
}

// The Mac refuses a whole set over one group outside the limits, so an import
// keeps such a group out and brings in the rest of the file.
func TestBlockGroupImportRefusesWhatTheRoutesRefuse(t *testing.T) {
	for _, tc := range []struct {
		name, reason string
		group        map[string]any
	}{
		{"long name", "name must be 1 to 80 characters", map[string]any{"name": strings.Repeat("é", 81)}},
		{"blank name", "name must be 1 to 80 characters", map[string]any{"name": "  "}},
		{"no name", "name is required", map[string]any{}},
		{"too many sites", "domains holds at most 200 sites", map[string]any{"name": "Bad", "domains": manySites(201)}},
		{"bad site", "is not a site address", map[string]any{"name": "Bad", "domains": []string{"https://x.com/a"}}},
		{"no minutes", "dailyLimitMinutes must be", map[string]any{"name": "Bad", "daily_limit_minutes": nil}},
		{"too many minutes", "dailyLimitMinutes must be", map[string]any{"name": "Bad", "daily_limit_minutes": 1441}},
		{"start is the end", "must differ", map[string]any{"name": "Bad", "schedule_from": "17:00"}},
		{"id the Mac refuses", "id must be", map[string]any{"name": "Bad", "id": "a_b"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := newHarness(t)
			if tc.group["id"] == nil {
				tc.group["id"] = "bad"
			}
			job := h.run(groupsFile(tc.group, map[string]any{"id": "good", "name": "Good"}), Options{Content: ContentDevice})
			if job.Totals.Error != 1 || len(job.Errors) != 1 || !strings.Contains(job.Errors[0].Reason, tc.reason) {
				t.Fatalf("job = %+v, want one error with %q", job, tc.reason)
			}
			if list := h.list("block_group", false); len(list) != 1 || list[0].String("id") != "good" {
				t.Fatalf("groups = %v, want only the good one", list)
			}
		})
	}
}

// An overwrite is checked on the merged group, as a PATCH is.
func TestBlockGroupImportOverwriteChecked(t *testing.T) {
	h := newHarness(t)
	h.run(groupsFile(map[string]any{"id": "g1", "name": "Mine", "schedule_from": "10:00", "schedule_to": "12:00"}), Options{})
	job := h.run(groupsFile(map[string]any{"id": "g1", "name": "Theirs", "schedule_to": "10:00"}), Options{Existing: "overwrite"})
	if job.Totals.Error != 1 || h.list("block_group", false)[0].String("name") != "Mine" {
		t.Fatalf("job = %+v", job)
	}
	job = h.run(groupsFile(map[string]any{"id": "g1", "schedule_to": "11:00"}), Options{Existing: "overwrite"})
	if job.Totals.Update != 1 || job.Totals.Error != 0 {
		t.Fatalf("job = %+v", job)
	}
}

func TestBlockGroupImportStoresSitesAsTheRoutesDo(t *testing.T) {
	h := newHarness(t)
	sites := append(manySites(200), "S1.com ", "s2.com")
	job := h.run(groupsFile(map[string]any{"id": "g1", "name": " " + strings.Repeat("é", 80) + " ", "domains": sites}), Options{})
	if job.Totals.Error != 0 {
		t.Fatalf("job = %+v", job)
	}
	g := h.list("block_group", false)[0]
	want, _ := json.Marshal(manySites(200))
	if g.String("name") != strings.Repeat("é", 80) || string(g["domains"]) != string(want) {
		t.Fatalf("group = %v", g)
	}
}

// A field the file leaves out gets the default a create gives it.
func TestBlockGroupImportFillsDefaults(t *testing.T) {
	h := newHarness(t)
	h.run(groupsFile(map[string]any{"id": "g1", "name": "Bare"}), Options{})
	g := h.list("block_group", false)[0]
	if string(g["domains"]) != "[]" || !g.Bool("enabled") || g.String("schedule_days") != "1,2,3,4,5" ||
		g.String("schedule_from") != "09:00" || g.String("schedule_to") != "17:00" || g.Number("daily_limit_minutes") != 30 {
		t.Fatalf("group = %v", g)
	}
}

func TestBlockGroupImportStopsAtFifty(t *testing.T) {
	h := newHarness(t)
	if job := h.run(groupsFile(manyGroups("a", 30)...), Options{}); job.Totals.Create != 30 {
		t.Fatalf("job = %+v", job)
	}
	// Deleted groups take no place; 20 of the 30 live ones fit.
	gone := map[string]any{"id": "gone", "name": strings.Repeat("x", 81), "deleted_at": 5}
	file := groupsFile(append([]map[string]any{gone}, manyGroups("b", 30)...)...)
	plan, err := h.svc.Preview(context.Background(), h.uid, []byte(file), Options{})
	if err != nil {
		t.Fatal(err)
	}
	if last := plan.Rows[len(plan.Rows)-1]; last.Outcome != OutcomeSkip || last.Reason != ReasonBlockGroupCap {
		t.Fatalf("last row = %+v", last)
	}
	job := h.run(file, Options{})
	if job.Totals.Create != 21 || job.Totals.Skip != 10 || job.Totals.Error != 0 {
		t.Fatalf("job = %+v", job)
	}
	if n := len(h.list("block_group", false)); n != 50 {
		t.Fatalf("%d live groups, want 50", n)
	}
	// A group the account has is still updated, and one the file deletes makes room.
	full := groupsFile(map[string]any{"id": "a-0", "name": "Renamed"}, map[string]any{"id": "a-1", "deleted_at": 9}, manyGroups("c", 1)[0], manyGroups("d", 1)[0])
	job = h.run(full, Options{Existing: "overwrite"})
	if job.Totals.Update != 2 || job.Totals.Create != 1 || job.Totals.Skip != 1 {
		t.Fatalf("job = %+v", job)
	}
	if n := len(h.list("block_group", false)); n != 50 {
		t.Fatalf("%d live groups, want 50", n)
	}
}
