package httpapi

import "testing"

// The sync endpoint tells the clean-up how far a trashing device had synced
// (openspec/specs/hupo-trash-keeps-tasks).
func TestSyncKeepsTasksTheTrashingDeviceNeverReceived(t *testing.T) {
	e := ownerEnv(t)
	op := func(id, entity, entityID, field string, value any, ts int64, device string) map[string]any {
		o := rop(id, entity, entityID, field, value, ts)
		o["device"] = device
		return o
	}
	sync := func(device string, cursor any, ops ...map[string]any) map[string]any {
		resp, out := e.do("POST", "/api/v1/sync", map[string]any{"device": device, "cursor": cursor, "ops": ops})
		e.mustStatus(resp, 200, out)
		return out
	}
	phone := sync("phone", 0, op("p", "project", "P", "name", "Garden", 100, "phone"))
	sync("laptop", 0,
		op("t1", "task", "t1", "title", "Water", 200, "laptop"),
		op("t2", "task", "t1", "project_id", "P", 200, "laptop"))
	sync("phone", phone["cursor"], op("del", "project", "P", "deleted_at", 300, 300, "phone"))

	resp, out := e.do("POST", "/api/v1/trash/purge", nil)
	e.mustStatus(resp, 200, out)
	resp, out = e.do("GET", "/api/v1/tasks/t1", nil)
	e.mustStatus(resp, 200, out)
	if out["project_id"] != nil {
		t.Fatalf("t1 = %v, want it in the Inbox", out)
	}
}
