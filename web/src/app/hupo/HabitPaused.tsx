// A paused habit in the app (fork change hupo-habit-pause): the line and Resume that
// take the place of today's check-in, and the rows the habit screens read.
import { useMemo } from 'react'
import { formatDate } from '../../lib/dates'
import { resume } from '../../lib/habitActions'
import { shownHabits } from '../../lib/hupo/habitPause'
import { pauseOf, type Pause } from '../../lib/hupo/pauseState'
import { t } from '../../lib/i18n'
import { useLiveTasks } from '../../lib/liveTasks'
import type { Task } from '../../lib/types'
import { Button, type HueName } from '../../ui'
import { act } from '../actionError'
import { showUndoToast } from '../bulk/toastStore'
import { useHabitOptions } from '../habits/useHabitOptions'
import { navigate } from '../router'

/** useLiveTasks as the habit screens show it: a habit paused without an end among the open ones, its days skipped. */
export function useShownHabits(today: string): readonly Task[] | undefined {
  const tasks = useLiveTasks()
  const { tallies } = useHabitOptions()
  return useMemo(() => tasks && shownHabits(tasks, today, tallies), [tasks, today, tallies])
}

/** "Paused until 20 Nov", or "Paused" without an end. */
const pausedText = (pause: Pause) => (pause.until ? t('Paused until {date}', { date: formatDate(pause.until, 'compact') }) : t('Paused'))

function ResumeButton({ task }: { task: Task }) {
  return <Button size="sm" variant="secondary" className="touch-target" onClick={() => act(resume(task.id).then((r) => { if (r?.entry) showUndoToast(r.label, r.entry.id) }))} data-resume>{t('Resume')}</Button>
}

export function HabitPaused({ task, today }: { task: Task; today: string }) {
  const pause = pauseOf(task, today)
  if (!pause) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-habit-paused>
      <p className="text-body text-default">{pausedText(pause)}</p>
      <ResumeButton task={task} />
    </div>
  )
}

/** A paused habit in a list of habits: its title, the pause and Resume, with nothing to check in. */
export function HabitPausedRow({ task, today, hue }: { task: Task; today: string; hue: HueName }) {
  const pause = pauseOf(task, today)
  if (!pause) return null
  return (
    <li data-hue={hue} data-habit-row={task.id} data-habit-paused className="flex min-h-11 items-center gap-3 rounded-control px-2 py-1.5">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-hue-solid" aria-hidden="true" />
      <button type="button" onClick={() => navigate({ view: 'habits', id: task.id })} data-habit-open
        className="touch-target min-w-0 flex-1 rounded-control text-start focus-visible:outline-2 focus-visible:outline-focus">
        <span className="block truncate text-body text-default" data-habit-title>{task.title || t('Untitled')}</span>
        <span className="block truncate text-meta text-muted">{pausedText(pause)}</span>
      </button>
      <ResumeButton task={task} />
    </li>
  )
}
