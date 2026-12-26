package rules

import (
	"context"
	"time"
)

// Fork-only (Hupomnemata): the time triggers when the user's clock changes and
// after Pause all, and the tasks the Tracked time step counts.

// userTick is a user's last tick: when it was, and the zone they were in.
type userTick struct {
	at     int64
	offset int
}

// clockShift notes this tick of a user and returns, for a rule's watermark, how
// far (ms) their clock went forward since it: a clock change, or a zone further
// east. The times it jumped over never came, so they are due now. A watermark
// set after the last tick is a rule just turned on, which has missed nothing.
func (e *Engine) clockShift(uid string, offset int, now int64) func(watermark int64) int64 {
	e.mu.Lock()
	defer e.mu.Unlock()
	last, ok := e.ticks[uid]
	if e.ticks == nil {
		e.ticks = map[string]userTick{}
	}
	e.ticks[uid] = userTick{at: now, offset: offset}
	return func(watermark int64) int64 {
		if !ok || offset <= last.offset || watermark > last.at {
			return 0
		}
		return int64(offset-last.offset) * time.Minute.Milliseconds()
	}
}

// resumeUser ends Pause all. The user's time triggers go on from now: what came
// due during the pause does not run (spec "Limits and pauses"). Resuming
// without a pause changes nothing.
func (s *Store) resumeUser(ctx context.Context, userID string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	res, err := tx.ExecContext(ctx, `DELETE FROM user_rules_paused WHERE user_id = ?`, userID)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return err
	}
	// A shared routine runs as run_as, whoever its row was made for.
	if _, err := tx.ExecContext(ctx, `UPDATE rule_state SET watermark_ms = ? WHERE watermark_ms > 0 AND COALESCE(NULLIF(run_as, ''), user_id) = ?`,
		s.now().UnixMilli(), userID); err != nil {
		return err
	}
	return tx.Commit()
}

// countedTask reports whether a task's time counts, as in Statistics: neither
// the task nor its project is in the Trash. It returns the task's project.
func (st *runState) countedTask(id string) (string, bool) {
	t, ok := st.liveTask(id)
	if !ok {
		return "", false
	}
	pid := t.String("project_id")
	if pid == "" {
		return "", true
	}
	_, ok = st.liveProject(pid)
	return pid, ok
}
