package push

import (
	"context"
	"time"

	"github.com/OpenTodoApp/opentodo/internal/digest"
	"github.com/OpenTodoApp/opentodo/internal/habits"
	"github.com/OpenTodoApp/opentodo/internal/recurrence"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// habitPaused reports whether t is a habit paused on the user's logical today
// (fork change hupo-habit-pause): its reminders are dropped, those at a fixed
// time too, which do not follow the due date the pause moved.
func (s *Service) habitPaused(ctx context.Context, uid string, t opsync.Entity) (bool, error) {
	return pausedAt(ctx, s.sync, s.zone, uid, t, s.now())
}

// SetUserZone installs the user's time zone, read for the logical day of a
// habit's pause.
func (a *Apple) SetUserZone(f func(ctx context.Context, uid string) *time.Location) { a.zone = f }

// habitQuiet reports whether the due route drops the reminder of t firing at
// fireAt (Unix ms): a graduated habit fires none (habits-home D7), nor does a
// paused one on the firing day.
func (a *Apple) habitQuiet(ctx context.Context, uid string, t opsync.Entity, fireAt int64) (bool, error) {
	if !recurrence.Available(t["habit_graduated_at"]) {
		return true, nil
	}
	return pausedAt(ctx, a.sync, a.zone, uid, t, time.UnixMilli(fireAt))
}

// pausedAt reports whether t is a habit paused on the user's logical day of at.
func pausedAt(ctx context.Context, syncSvc *opsync.Service, zone func(context.Context, string) *time.Location, uid string, t opsync.Entity, at time.Time) (bool, error) {
	if t.String("habit_paused") == "" {
		return false, nil
	}
	prefs, err := syncSvc.Get(ctx, uid, "user_prefs", "me")
	if err != nil {
		return false, err
	}
	var loc *time.Location
	if zone != nil {
		loc = zone(ctx, uid)
	}
	return habits.Paused(t, habits.LogicalToday(at, loc, digest.DayStart(prefs.String("day_start")))), nil
}
