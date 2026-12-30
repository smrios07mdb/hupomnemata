package agenttools

import (
	"context"
	"errors"
	"fmt"

	"github.com/OpenTodoApp/opentodo/internal/habits"
	opsync "github.com/OpenTodoApp/opentodo/internal/sync"
)

// pause_habit and resume_habit (fork change hupo-habit-pause).

func init() {
	id := map[string]any{"type": "string", "description": "Habit id (see list_habits)."}
	register(tool{def: func(Caller) Definition {
		return writeDef("pause_habit", "Pause a habit",
			"Pause a habit from today. While paused it is not due and sends no reminder, and its days count neither as missed nor as done, so the streak is kept. "+
				"With until it comes back by itself on that day; without until it stays paused until resume_habit. Pausing a paused habit changes its end. "+
				"Days already missed before today stay missed; log them as skipped with log_habit if the user wants them excused. Undo with resume_habit.",
			object([]string{"id"}, map[string]any{
				"id":       id,
				"until":    map[string]any{"type": "string", "format": "date", "description": "The day the habit is back, YYYY-MM-DD, after today and at most 366 days away. Omit for no end."},
				"timezone": timezoneProp,
			}), false, true, nil, false)
	}, plan: (*Registry).planPauseHabit})
	register(tool{def: func(Caller) Definition {
		return writeDef("resume_habit", "Resume a habit",
			"End a habit's pause today: it is due again from its first scheduled day on or after today, and the days it was paused stay out of the streak.",
			object([]string{"id"}, map[string]any{"id": id, "timezone": timezoneProp}), false, true, nil, false)
	}, plan: (*Registry).planResumeHabit})
}

func (r *Registry) planPauseHabit(ctx context.Context, c Caller, a args, overlay ChangeSet) (Plan, error) {
	if err := a.only("", "id", "until", "timezone"); err != nil {
		return Plan{}, err
	}
	until, err := a.date("until")
	if err != nil {
		return Plan{}, err
	}
	return r.planPause(ctx, c, a, overlay, "pause_habit", "paused", func(id string, t opsync.Entity, tasks []opsync.Entity, today string, opts habits.Options) ([]habits.Write, error) {
		return habits.PlanPause(id, t, tasks, until, stamp(), today, opts)
	})
}

func (r *Registry) planResumeHabit(ctx context.Context, c Caller, a args, overlay ChangeSet) (Plan, error) {
	if err := a.only("", "id", "timezone"); err != nil {
		return Plan{}, err
	}
	return r.planPause(ctx, c, a, overlay, "resume_habit", "resumed", func(id string, t opsync.Entity, tasks []opsync.Entity, today string, opts habits.Options) ([]habits.Write, error) {
		return habits.PlanResume(id, t, tasks, stamp(), today, opts)
	})
}

type pausePlanner func(id string, t opsync.Entity, tasks []opsync.Entity, today string, opts habits.Options) ([]habits.Write, error)

func (r *Registry) planPause(ctx context.Context, c Caller, a args, overlay ChangeSet, name, status string, plan pausePlanner) (Plan, error) {
	id, err := a.str("id")
	if err != nil || id == "" {
		return Plan{}, argErr("id: the habit id is required")
	}
	today, _, err := r.habitToday(ctx, c.UserID, a)
	if err != nil {
		return Plan{}, err
	}
	snap, err := r.loadFor(ctx, c, overlay)
	if err != nil {
		return Plan{}, err
	}
	t, err := snap.habitOf(id)
	if err != nil {
		return Plan{}, err
	}
	if err := snap.checkTaskRoles([]opsync.Entity{t}, "due"); err != nil {
		return Plan{}, err
	}
	opts, err := r.habitOptions(ctx, c.UserID)
	if err != nil {
		return Plan{}, err
	}
	writes, err := plan(id, t, snap.tasks, today, opts)
	if err != nil {
		return Plan{}, pauseError(err)
	}
	var cs ChangeSet
	row := t
	for _, w := range writes {
		ch := Change{Entity: "task", EntityID: w.ID, Create: w.Create, Patch: w.Patch}
		if cur := snap.task(w.ID); cur != nil && !w.Create {
			ch.Base = base(cur, w.Patch)
		}
		if w.ID == id {
			row = merge(t, w.Patch)
		}
		cs = append(cs, ch)
	}
	item := map[string]any{"id": id, "status": status, "paused": false, "paused_until": nil, "current_date": nil}
	if p, ok := habits.PauseOf(row, today); ok {
		item["paused"] = true
		if p.Until != "" {
			item["paused_until"] = p.Until
		}
	}
	if d := taskDue(row); d != nil && !habits.Held(row) {
		item["current_date"] = d.Date
	}
	out := result(name, []map[string]any{item}, 1)
	out["undo"] = "Every change is in the habit's history. resume_habit ends a pause, pause_habit starts one again."
	return Plan{Result: out, Changes: cs, Count: 1}, nil
}

// pauseError is a planner's refusal as the assistant can explain it.
func pauseError(err error) error {
	switch {
	case errors.Is(err, habits.ErrPauseDate):
		return toolErr("invalid_input", "until: must be a day after today; nothing was changed")
	case errors.Is(err, habits.ErrPauseLong):
		return toolErr("invalid_input", fmt.Sprintf("until: must be at most %d days away; omit it to pause without an end; nothing was changed", habits.MaxPauseDays))
	case errors.Is(err, habits.ErrPauseEnds):
		return toolErr("invalid_input", "until: the habit's repeat rule ends before it has a day on or after that date; nothing was changed")
	case errors.Is(err, habits.ErrPauseAvoid):
		return toolErr("invalid_input", "id: a habit to avoid cannot be paused; nothing was changed")
	case errors.Is(err, habits.ErrNotPaused):
		return toolErr("not_paused", "the habit is not paused; nothing was changed")
	case errors.Is(err, habits.ErrGraduated):
		return toolErr("graduated", "the habit is graduated, not tracked; the user can resume it in the app; nothing was changed")
	case errors.Is(err, habits.ErrNoDate):
		return toolErr("invalid_input", "id: the habit has no date yet; give it one with schedule_tasks first; nothing was changed")
	case errors.Is(err, habits.ErrContinued), errors.Is(err, habits.ErrNotAHabit):
		return toolErr("not_a_habit", "the task is not an open habit; nothing was changed")
	}
	return err
}
