package httpapi

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// The day a repeating task is completed on the server is the user's own
// (OpenSpec change completions-on-the-users-day).

// eveningBefore freezes the clock at 01:00 on 14 October 2026 where the server
// is, while the user's device, five hours behind, still says 13 October.
func eveningBefore(e *env) {
	e.t.Helper()
	at := time.Date(2026, 10, 14, 1, 0, 0, 0, time.Local)
	e.now.Freeze(at)
	_, offset := at.Zone()
	e.do("POST", "/api/v1/sync", map[string]any{"device": "devA", "cursor": 0, "ops": []any{}, "tzOffset": offset/60 - 300})
}

func (e *env) dueDate(id string) string {
	e.t.Helper()
	return e.task(id)["due"].(map[string]any)["date"].(string)
}

// overdueDaily is a daily task last due on the 12th: completed on the 13th it
// is next due that same day, completed on the 14th it would jump to the 15th.
func (e *env) overdueDaily() string {
	e.t.Helper()
	return e.newTask(map[string]any{"title": "Water the plants", "due": map[string]any{"date": "2026-10-12"}, "recurrence": "every day"})
}

func TestCompletionsUseTheUsersDay(t *testing.T) {
	e, c := davSetup(t)
	eveningBefore(e)
	e.allowWrites(true)
	e.allowMyAssistants(true)
	_, agent := e.namedToken("Planner", "agent")
	done := map[string]func(id string){
		"PATCH": func(id string) {
			resp, out := e.do("PATCH", "/api/v1/tasks/"+id, map[string]any{"completed_at": e.now.Now().UnixMilli()})
			e.mustStatus(resp, 200, out)
		},
		"one occurrence": func(id string) {
			resp, out := e.do("POST", "/api/v1/tasks/"+id+"/occurrences/2026-10-12/complete", nil)
			e.mustStatus(resp, 200, out)
		},
		"an assistant": func(id string) {
			e.mustTool(agent, "complete_tasks", map[string]any{"ids": []string{id}})
		},
		"a calendar app": func(id string) {
			_, ics := c.must("GET", c.cal("inbox")+id+".ics", "", 200)
			c.must("PUT", c.cal("inbox")+id+".ics", strings.Replace(ics, "STATUS:NEEDS-ACTION", "STATUS:COMPLETED", 1), 204)
		},
	}
	for how, complete := range done {
		t.Run(how, func(t *testing.T) {
			id := e.overdueDaily()
			complete(id)
			if got := e.dueDate(id); got != "2026-10-13" {
				t.Fatalf("next due %s, want the user's today, 2026-10-13", got)
			}
		})
	}

	t.Run("after completion", func(t *testing.T) {
		id := e.newTask(map[string]any{"title": "Descale", "due": map[string]any{"date": "2026-10-13"}, "recurrence": "every 3 days after completion"})
		done["an assistant"](id)
		if got := e.dueDate(id); got != "2026-10-16" {
			t.Fatalf("next due %s, want three days after the user's 13th", got)
		}
	})

	t.Run("a named zone still decides", func(t *testing.T) {
		id := e.overdueDaily()
		e.mustTool(agent, "complete_tasks", map[string]any{"ids": []string{id}, "timezone": "Pacific/Kiritimati"})
		if got := e.dueDate(id); got != "2026-10-15" {
			t.Fatalf("next due %s, want 2026-10-15", got)
		}
	})

	t.Run("the day start", func(t *testing.T) {
		if _, err := e.sync.ApplyStrict(t.Context(), e.userID(), []opsync.Op{{ID: "ds", Entity: "user_prefs", EntityID: "me", Field: "day_start", Value: json.RawMessage(`"04:00"`), TS: e.now.Now().UnixMilli(), Device: "devA"}}); err != nil {
			t.Fatal(err)
		}
		e.now.Freeze(e.now.Now().Add(6 * time.Hour)) // 02:00 on the 14th for the user: still the 13th
		id := e.overdueDaily()
		done["PATCH"](id)
		if got := e.dueDate(id); got != "2026-10-13" {
			t.Fatalf("next due %s, want 2026-10-13 before the day starts", got)
		}
	})
}

// A public link's visitor completes on the day of the link's owner.
func TestPublicLinkCompletesOnTheOwnersDay(t *testing.T) {
	e := ownerEnv(t)
	eveningBefore(e)
	house := e.newProject(map[string]any{"name": "House"})
	id := e.newTask(map[string]any{"title": "Water the plants", "project_id": house, "due": map[string]any{"date": "2026-10-12"}, "recurrence": "every day"})
	secret, _ := publicLink(t, e, house, map[string]any{"rights": "tick"})
	resp, out := newClientFor(e).do("POST", "/api/v1/public/"+secret+"/tick", map[string]any{"taskId": id, "completed": true})
	if resp.StatusCode >= 300 {
		t.Fatalf("tick = %d %v", resp.StatusCode, out)
	}
	if got := e.dueDate(id); got != "2026-10-13" {
		t.Fatalf("next due %s, want 2026-10-13", got)
	}
}
