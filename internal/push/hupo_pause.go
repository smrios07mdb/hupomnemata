package push

import (
	"context"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/digest"
	"github.com/OpenTodoApp/opentodo/internal/habits"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// habitPaused reports whether t is a habit paused on the user's logical today
// (fork change hupo-habit-pause): its reminders are dropped, those at a fixed
// time too, which do not follow the due date the pause moved.
func (s *Service) habitPaused(ctx context.Context, uid string, t opsync.Entity) (bool, error) {
	if t.String("habit_paused") == "" {
		return false, nil
	}
	prefs, err := s.sync.Get(ctx, uid, "user_prefs", "me")
	if err != nil {
		return false, err
	}
	var loc *time.Location
	if s.zone != nil {
		loc = s.zone(ctx, uid)
	}
	return habits.Paused(t, habits.LogicalToday(s.now(), loc, digest.DayStart(prefs.String("day_start")))), nil
}
