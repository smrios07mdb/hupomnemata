package importer

import "testing"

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
