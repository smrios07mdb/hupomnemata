// Hupomnemata: a habit to avoid counts its clean days from its date, so a tick
// like a task writes nothing. Slips are logged in Habits.
import { habitRule, isAvoidHabit } from '../habits'
import type { Task } from '../types'

/** Whether a tick on `task` is ignored. Once the repeat is stopped it has no clean days, and completes as usual. */
export function tickIgnored(task: Pick<Task, 'habit' | 'habit_mode' | 'recurrence'> | null | undefined): boolean {
  return !!task?.habit && isAvoidHabit(task) && !!habitRule(task)
}
