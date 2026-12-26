import { beforeEach, describe, expect, it } from 'vitest'

import { prefsFromRow, PREFS_KEY } from './ot/prefs'
import {
  DEFAULT_POMODORO,
  POMODORO_KEY,
  readPomodoroPrefs,
  savePomodoroPrefs,
} from './pomodoroPrefs'

/** What `refreshAccountPrefs` stores for a `user_prefs` row. */
function account(row: Record<string, unknown> | null) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefsFromRow(row, 1)))
}

describe('pomodoro prefs (Hupomnemata P7: the account’s lengths)', () => {
  beforeEach(() => localStorage.clear())

  it('defaults to 25 / 5 / 15, a long break every 4, full tray text', () => {
    expect(DEFAULT_POMODORO).toEqual({
      focus: 25,
      short: 5,
      long: 15,
      every: 4,
      compact: false,
    })
    expect(readPomodoroPrefs()).toEqual(DEFAULT_POMODORO)
  })

  it('reads the four lengths from user_prefs', () => {
    account({ focus_work_minutes: 50, focus_short_break_minutes: 10, focus_long_break_minutes: 30, focus_long_break_every: 2 })
    expect(readPomodoroPrefs()).toEqual({ focus: 50, short: 10, long: 30, every: 2, compact: false })
  })

  it('clamps into the shell’s ranges: server 50/10/120/3 → 50/10/90/3', () => {
    account({ focus_work_minutes: 50, focus_short_break_minutes: 10, focus_long_break_minutes: 120, focus_long_break_every: 3 })
    expect(readPomodoroPrefs()).toEqual({ focus: 50, short: 10, long: 90, every: 3, compact: false })
    account({ focus_work_minutes: 180, focus_short_break_minutes: 75, focus_long_break_minutes: 180, focus_long_break_every: 12 })
    expect(readPomodoroPrefs()).toEqual({ focus: 180, short: 60, long: 90, every: 12, compact: false })
  })

  it('0 and missing values are the web app’s defaults: 25 / 5 / 15 / 4', () => {
    account({ focus_work_minutes: 0, focus_short_break_minutes: 0 })
    expect(readPomodoroPrefs()).toEqual(DEFAULT_POMODORO)
    account(null)
    expect(readPomodoroPrefs()).toEqual(DEFAULT_POMODORO)
  })

  it('ignores lengths stored on the Mac by an older build; compact stays per Mac', () => {
    localStorage.setItem(POMODORO_KEY, JSON.stringify({ focus: 50, short: 10, compact: true }))
    expect(readPomodoroPrefs()).toEqual({ ...DEFAULT_POMODORO, compact: true })
  })

  it('survives junk', () => {
    localStorage.setItem(POMODORO_KEY, '{not json')
    expect(readPomodoroPrefs()).toEqual(DEFAULT_POMODORO)
    localStorage.setItem(POMODORO_KEY, JSON.stringify({ compact: 'yes' }))
    expect(readPomodoroPrefs()).toEqual(DEFAULT_POMODORO)
    localStorage.setItem(PREFS_KEY, 'null')
    expect(readPomodoroPrefs()).toEqual(DEFAULT_POMODORO)
  })

  it('saves only compact', () => {
    savePomodoroPrefs({ compact: true })
    expect(JSON.parse(localStorage.getItem(POMODORO_KEY)!)).toEqual({ compact: true })
    expect(readPomodoroPrefs()).toEqual({ ...DEFAULT_POMODORO, compact: true })
  })
})
