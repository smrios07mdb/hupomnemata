// A paused habit in the app (fork change hupo-habit-pause): the line and Resume that
// take the place of today's check-in, and the rows the habit screens read.
import { useMemo } from 'react'
import { formatDate } from '../../lib/dates'
import { resume } from '../../lib/habitActions'
import { shownHabits } from '../../lib/hupo/habitPause'
import { pauseOf } from '../../lib/hupo/pauseState'
import { t } from '../../lib/i18n'
import { useLiveTasks } from '../../lib/liveTasks'
import type { Task } from '../../lib/types'
import { Button } from '../../ui'
import { act } from '../actionError'
import { showUndoToast } from '../bulk/toastStore'

/** useLiveTasks as the habit screens show it: a habit paused without an end among the open ones, its days skipped. */
export function useShownHabits(today: string): readonly Task[] | undefined {
  const tasks = useLiveTasks()
  return useMemo(() => tasks && shownHabits(tasks, today), [tasks, today])
}

export function HabitPaused({ task, today }: { task: Task; today: string }) {
  const pause = pauseOf(task, today)
  if (!pause) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-habit-paused>
      <p className="text-body text-default">{pause.until ? t('Paused until {date}', { date: formatDate(pause.until, 'compact') }) : t('Paused')}</p>
      <Button size="sm" variant="secondary" onClick={() => act(resume(task.id).then((r) => { if (r?.entry) showUndoToast(r.label, r.entry.id) }))} data-resume>{t('Resume')}</Button>
    </div>
  )
}
