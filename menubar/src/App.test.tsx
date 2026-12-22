import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  session: { user: null as { id: string } | null, loading: false },
  native: {} as Record<string, ReturnType<typeof vi.fn>>,
  /** Every `watchPopover` listener, so a test can show the popover. */
  popover: new Set<(shown: boolean) => void>(),
  /** Every `watchPomodoro` listener, so a test can send a snapshot. */
  pomodoro: new Set<() => void>(),
  /** Every `watchBlocker` listener, so a test can send the shell's state. */
  blocker: new Set<(s: unknown) => void>(),
  listGroups: vi.fn(async () => [] as unknown[]),
  /**
   * The API's answers (P8): every request the client sends in these tests
   * reaches this, never the network. Unanswered paths are a 503.
   */
  api: null as null | ((path: string, method: string) => { status?: number; body?: unknown } | undefined),
  apiCalls: [] as string[],
  clearToken: vi.fn(async () => {}),
  /** The session sync (P7) is its own module, tested with a fake server. */
  sync: {
    created: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    settle: vi.fn(async (_ms?: number) => {}),
  },
}))

vi.mock('./sessionSync', () => ({
  SETTLE_MS: 5000,
  createSessionSync: (deps: unknown) => {
    h.sync.created(deps)
    return {
      start: () => {
        h.sync.start()
        return () => h.sync.stop()
      },
      settle: h.sync.settle,
      drain: async () => {},
    }
  },
}))

// Signed in is a token in the Keychain and a server in storage (P6, D6);
// loading is a Keychain read that has not answered yet.
vi.mock('./ot/keychain', () => ({
  readToken: () =>
    h.session.loading
      ? new Promise<null>(() => {})
      : Promise.resolve(
          h.session.user
            ? (localStorage.setItem('hup:mb:server', 'https://hupomnemata.fly.dev'), 'tok')
            : null,
        ),
  saveToken: async () => {},
  clearToken: h.clearToken,
}))
vi.mock('./loadToday', () => ({
  loadToday: async () => ({
    view: { rows: [], done: 0, total: 0, open: 0, trayTitle: '' },
    offline: false,
    tasks: [],
    me: { id: 'u1', keepOpenSubtasks: true },
    today: '2026-12-09',
  }),
}))
vi.mock('./native', () => {
  const nothing = async () => null
  const names = [
    'stretchOpen',
    'pomodoroState',
    'pomodoroConfigure',
    'pomodoroStart',
    'pomodoroPause',
    'pomodoroResume',
    'pomodoroExtend',
    'pomodoroSkip',
    'pomodoroStop',
    'registerShortcut',
    'unregisterShortcut',
    'showPopover',
    'spotifyState',
    'spotifyPlayPause',
    'spotifyPause',
    'spotifyNext',
    'spotifyPrevious',
    'spotifyPlayPreset',
    'soundConfigure',
    'meditationState',
    'meditationConfigure',
    'meditationStart',
    'meditationSnooze',
    'meditationSkip',
    'meditationEnd',
    'loginItemState',
    'loginItemSet',
    'blockerConfigure',
    'blockerState',
    'blockerCheck',
    'blockerDismissWarning',
    'sessionsPending',
    'sessionsAck',
    'sessionsClear',
  ]
  for (const n of names) h.native[n] = vi.fn(nothing)
  for (const n of ['setTrayTitle', 'setPopoverHeight', 'hidePopover', 'openDashboard', 'quitApp', 'openAutomationSettings']) {
    h.native[n] = vi.fn()
  }
  return {
    ...h.native,
    // Outside Tauri: the client's fetch is the page's, stubbed below (P8).
    inTauri: () => false,
    popoverIsShown: async () => false,
    watchPopover: (on: (shown: boolean) => void) => {
      h.popover.add(on)
      return () => h.popover.delete(on)
    },
    watchPomodoro: (on: () => void) => {
      h.pomodoro.add(on)
      return () => h.pomodoro.delete(on)
    },
    watchBlocker: (on: (s: unknown) => void) => {
      h.blocker.add(on)
      return () => h.blocker.delete(on)
    },
    watchMeditation: () => () => {},
    watchSessions: () => () => {},
  }
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

beforeEach(() => {
  h.api = null
  h.apiCalls = []
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url))
    const method = init?.method ?? 'GET'
    h.apiCalls.push(`${method} ${u.pathname}`)
    const r = h.api?.(u.pathname, method) ?? {
      status: 503,
      body: { error: { code: 'unavailable', message: 'test' } },
    }
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  })
})

import App from './App'
import { createClient } from './ot/client'
import { fakeServer } from './ot/fakeServer'
import { midnightsFrom } from './blockSchedule'
import { DEFAULT_POMODORO } from './pomodoroPrefs'

const show = () =>
  act(() => {
    for (const on of h.popover) on(true)
  })
const hide = () =>
  act(() => {
    for (const on of h.popover) on(false)
  })

describe('menubar App — pomodoro wiring (chunk 94)', () => {
  beforeEach(() => {
    // theme.ts reads the system appearance; jsdom has no matchMedia.
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    localStorage.clear()
    for (const f of Object.values(h.native)) f.mockClear()
    h.popover.clear()
  })

  it('signed in: sends the settings, shows the focus header, registers ⌥⇧F', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    expect(await screen.findByText('Focus · 25 min')).toBeInTheDocument()
    await waitFor(() =>
      expect(h.native.pomodoroConfigure).toHaveBeenCalledWith(DEFAULT_POMODORO),
    )
    expect(h.native.pomodoroStop).not.toHaveBeenCalled()
    // Sound (chunk 95): the stored choice goes to the shell beside it, and
    // the section sits under the tabs.
    expect(h.native.soundConfigure).toHaveBeenCalledWith(
      true,
      'spotify:playlist:37i9dQZF1DX7EF8wVxBVhG',
    )
    expect(screen.getByText('Sound · Spotify on this Mac')).toBeInTheDocument()
    expect(h.native.registerShortcut).toHaveBeenCalledWith(
      'Alt+Shift+F',
      expect.any(Function),
    )
  })

  it('sign-out stops the session and hides the header', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await screen.findByText('Focus · 25 min')
    expect(h.native.pomodoroStop).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(h.native.pomodoroStop).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Focus · 25 min')).toBeNull()
    expect(screen.queryByText('Sound · Spotify on this Mac')).toBeNull()
    // Sign-out sends Spotify nothing (D13): the session stop is the shell's.
    expect(h.native.spotifyPlayPause).not.toHaveBeenCalled()
    expect(h.native.setTrayTitle).toHaveBeenLastCalledWith('')
  })

  it('meditation: the schedule goes to the shell at sign-in and on every show', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() =>
      expect(h.native.meditationConfigure).toHaveBeenCalledTimes(1),
    )
    const first = h.native.meditationConfigure.mock.calls[0][0]
    expect(first).toMatchObject({ headsUp: 5, length: 5, pauseSpotify: true })
    // Six a day for 14 days, less whatever of today is already past.
    expect(first.due.length).toBeGreaterThanOrEqual(6 * 13)
    expect(first.due.length).toBeLessThanOrEqual(6 * 14)
    expect(first.due.every((t: number) => t > Date.now() - 1000)).toBe(true)
    expect(first.utcOffset).toBe(-new Date().getTimezoneOffset())

    show()
    await waitFor(() =>
      expect(h.native.meditationConfigure).toHaveBeenCalledTimes(2),
    )
    show()
    await waitFor(() =>
      expect(h.native.meditationConfigure).toHaveBeenCalledTimes(3),
    )
    expect(h.native.meditationEnd).not.toHaveBeenCalled()
    expect(h.native.registerShortcut).toHaveBeenCalledWith(
      'Alt+Shift+M',
      expect.any(Function),
    )
  })

  it('meditation: sign-out ends the session and clears the schedule', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(h.native.meditationConfigure).toHaveBeenCalled())
    h.native.meditationConfigure.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(h.native.meditationEnd).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(h.native.meditationConfigure).toHaveBeenCalledTimes(1),
    )
    expect(h.native.meditationConfigure.mock.calls[0][0].due).toEqual([])
    // Signed out, showing the popover sends no schedule.
    await screen.findByLabelText('API token')
    await act(async () => {})
    h.native.meditationConfigure.mockClear()
    show()
    expect(h.native.meditationConfigure).not.toHaveBeenCalled()
  })

  it('the reminder panel sits above the focus header', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    h.native.meditationConfigure.mockResolvedValue({
      status: 'due',
      dueAt: Date.now(),
      startedAt: null,
      endsAt: null,
      length: 5,
      pauseSpotify: true,
      nextDueAt: null,
    })
    render(<App />)
    const panel = await screen.findByRole('region', { name: 'Meditation reminder' })
    const focus = screen.getByRole('region', { name: 'Focus' })
    expect(
      panel.compareDocumentPosition(focus) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    h.native.meditationConfigure.mockResolvedValue(null)
  })

  // P14, D4b: the length and Start on the main view.
  describe('the Breathe row', () => {
    const snapshot = (status: string) => ({
      status,
      dueAt: status === 'due' || status === 'heads_up' ? Date.now() + 60_000 : null,
      startedAt: status === 'running' ? Date.now() : null,
      endsAt: status === 'running' ? Date.now() + 300_000 : null,
      length: 5,
      pauseSpotify: true,
      nextDueAt: null,
    })
    const row = () => screen.queryByRole('region', { name: 'Breathe' })
    afterEach(() => {
      h.native.meditationConfigure.mockResolvedValue(null)
      h.native.meditationStart.mockResolvedValue(null)
    })

    it('sits under the focus header; a step is sent and Start breathing starts', async () => {
      h.session = { user: { id: 'u1' }, loading: false }
      h.native.meditationStart.mockResolvedValue(snapshot('running'))
      render(<App />)
      const focus = await screen.findByRole('region', { name: 'Focus' })
      expect(row()).toHaveTextContent('5 min')
      expect(focus.nextElementSibling).toBe(row())
      fireEvent.click(screen.getByRole('button', { name: 'Longer breathing session' }))
      expect(row()).toHaveTextContent('6 min')
      await waitFor(() =>
        expect(h.native.meditationConfigure).toHaveBeenLastCalledWith(
          expect.objectContaining({ length: 6 }),
        ),
      )
      // Stretch is under it, with its videos behind one button.
      expect(row()!.nextElementSibling).toBe(screen.getByRole('region', { name: 'Stretch' }))
      fireEvent.click(screen.getByRole('button', { name: 'Videos' }))
      fireEvent.click(screen.getByRole('button', { name: /Tom Merrick/ }))
      expect(h.native.stretchOpen.mock.calls).toEqual([['DCdKTMlatYw']])
      fireEvent.click(screen.getByRole('button', { name: 'Start breathing' }))
      expect(h.native.meditationStart).toHaveBeenCalledTimes(1)
      // Running: the row goes.
      await waitFor(() => expect(row()).toBeNull())
      expect(screen.getByRole('region', { name: 'Focus' })).toBeInTheDocument()
    })

    it.each(['heads_up', 'due'])('%s: one stepper, the reminder’s', async (status) => {
      h.session = { user: { id: 'u1' }, loading: false }
      h.native.meditationConfigure.mockResolvedValue(snapshot(status))
      render(<App />)
      await screen.findByRole('region', { name: 'Meditation reminder' })
      expect(row()).toBeNull()
      expect(screen.getAllByRole('group', { name: 'Breathing length' })).toHaveLength(1)
    })

    it('not while signed out', async () => {
      h.session = { user: null, loading: false }
      render(<App />)
      await screen.findByLabelText('API token')
      expect(row()).toBeNull()
      expect(screen.queryByRole('button', { name: 'Start breathing' })).toBeNull()
    })
  })

  it('while the session is loading, nothing is sent', () => {
    h.session = { user: null, loading: true }
    render(<App />)
    expect(h.native.meditationConfigure).not.toHaveBeenCalled()
    expect(h.native.meditationEnd).not.toHaveBeenCalled()
    expect(h.native.pomodoroStop).not.toHaveBeenCalled()
    expect(h.native.pomodoroConfigure).not.toHaveBeenCalled()
    expect(h.native.soundConfigure).not.toHaveBeenCalled()
  })
})

describe('menubar App — Settings (chunk 97)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    localStorage.clear()
    for (const f of Object.values(h.native)) f.mockClear()
    h.popover.clear()
  })

  const footer = () =>
    [...document.querySelectorAll('.mb-foot button')].map((b) => b.textContent)
  const openSettings = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    return screen.getByRole('region', { name: 'Settings' })
  }

  it('signed in: the footer is Open Hupomnemata · Settings · Sign out · Quit', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await screen.findByText('Focus · 25 min')
    expect(footer()).toEqual(['Open Hupomnemata', 'Settings', 'Sign out', 'Quit'])
  })

  it('signed out: no Settings, Theme stays in the footer', () => {
    h.session = { user: null, loading: false }
    render(<App />)
    expect(footer()).toEqual(['Open Hupomnemata', 'Theme: Auto', 'Quit'])
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull()
  })

  it('Settings replaces the focus header, tabs and Sound; the reminder stays', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    h.native.meditationConfigure.mockResolvedValue({
      status: 'due',
      dueAt: Date.now(),
      startedAt: null,
      endsAt: null,
      length: 5,
      pauseSpotify: true,
      nextDueAt: null,
    })
    render(<App />)
    await screen.findByRole('region', { name: 'Meditation reminder' })
    await openSettings()
    expect(screen.getByRole('region', { name: 'Meditation reminder' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Focus' })).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByText('Sound · Spotify on this Mac')).toBeNull()
    for (const name of ['Focus', 'Sound', 'Meditation', 'Hotkeys', 'General']) {
      expect(screen.getByRole('group', { name })).toBeInTheDocument()
    }
    h.native.meditationConfigure.mockResolvedValue(null)
  })

  it('Done closes it', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
    expect(screen.getByText('Focus · 25 min')).toBeInTheDocument()
  })

  it('Esc closes it and does not hide the popover', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await openSettings()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
    expect(h.native.hidePopover).not.toHaveBeenCalled()
    // Closed, Esc hides the popover as before.
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(h.native.hidePopover).toHaveBeenCalledTimes(1)
  })

  it('the popover hiding closes it', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await openSettings()
    hide()
    expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
  })

  it('⌥H closes it and forces Scratchpad', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await screen.findByText('Focus · 25 min')
    await waitFor(() =>
      expect(h.native.registerShortcut).toHaveBeenCalledWith('Alt+H', expect.any(Function)),
    )
    const press = h.native.registerShortcut.mock.calls.find((c) => c[0] === 'Alt+H')![1]
    await openSettings()
    await act(async () => {
      press()
    })
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull(),
    )
    expect(screen.getByRole('tab', { name: /Scratchpad/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('Sound rereads its prefs after Settings closes', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await screen.findByText('Focus · 25 min')
    expect(screen.getByRole('button', { name: 'Binaural' })).toBeInTheDocument()
    await openSettings()
    fireEvent.change(screen.getByRole('textbox', { name: 'Binaural name' }), {
      target: { value: 'Mine' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByRole('button', { name: 'Mine' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Binaural' })).toBeNull()
  })

  it('Theme moved into Settings › General', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(localStorage.getItem('hupo.menubar.theme')).toBe('dark')
    expect(document.documentElement.dataset.mode).toBe('dark')
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }))
    expect(localStorage.getItem('hupo.menubar.theme')).toBeNull()
  })

  it('sign-in configures Sound with his own playlist when set', async () => {
    const MINE = 'spotify:playlist:37i9dQZF1DWZeKCadgRdKQ'
    localStorage.setItem(
      'hup:mb:sound',
      JSON.stringify({ auto: true, preset: 'binaural', playlists: { binaural: { label: 'Mine', uri: MINE } } }),
    )
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(h.native.soundConfigure).toHaveBeenCalledWith(true, MINE))
  })
})

describe('menubar App — Quit and Sign out (Hupomnemata P6)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    localStorage.clear()
    for (const f of Object.values(h.native)) f.mockClear()
    h.popover.clear()
    h.clearToken.mockClear()
  })

  async function signedIn() {
    h.session = { user: { id: 'u1' }, loading: false }
    const view = render(<App />)
    await screen.findByText('Focus · 25 min')
    return view
  }

  const lastCall = (f: ReturnType<typeof vi.fn>) => {
    const order = f.mock.invocationCallOrder
    return order[order.length - 1]
  }

  it('Quit stops the focus and ends the breathing first, then quits', async () => {
    await signedIn()
    fireEvent.click(screen.getByRole('button', { name: 'Quit' }))
    await waitFor(() => expect(h.native.quitApp).toHaveBeenCalledTimes(1))
    expect(lastCall(h.native.pomodoroStop)).toBeLessThan(lastCall(h.native.quitApp))
    expect(lastCall(h.native.meditationEnd)).toBeLessThan(lastCall(h.native.quitApp))
    // The last segment and session written first, 5 s at most (P7).
    expect(h.sync.settle).toHaveBeenCalledWith(5000)
    expect(lastCall(h.native.pomodoroStop)).toBeLessThan(lastCall(h.sync.settle))
    expect(lastCall(h.sync.settle)).toBeLessThan(lastCall(h.native.quitApp))
  })

  it('Sign out stops the focus, forgets the token and shows sign-in', async () => {
    await signedIn()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(h.clearToken).toHaveBeenCalledTimes(1))
    expect(h.native.pomodoroStop).toHaveBeenCalled()
    expect(h.native.meditationEnd).toHaveBeenCalled()
    expect(await screen.findByLabelText('API token')).toBeInTheDocument()
  })

  it('Sign out drains with the 5 s limit before the token goes (P7)', async () => {
    h.sync.settle.mockClear()
    h.clearToken.mockClear()
    await signedIn()
    expect(h.sync.start).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(h.clearToken).toHaveBeenCalledTimes(1))
    expect(h.sync.settle).toHaveBeenCalledWith(5000)
    // The stop comes first (the signed-out effect stops once more after).
    expect(h.native.pomodoroStop.mock.invocationCallOrder[0]).toBeLessThan(lastCall(h.sync.settle))
    expect(lastCall(h.sync.settle)).toBeLessThan(lastCall(h.clearToken))
    // The sync stops with the account.
    await waitFor(() => expect(h.sync.stop).toHaveBeenCalled())
  })

  it('the sync gets the ledger commands, the popover and sessions events, and a toast', async () => {
    h.sync.created.mockClear()
    await signedIn()
    const deps = h.sync.created.mock.calls.at(-1)![0] as Record<string, unknown> & {
      ledger: Record<string, unknown>
    }
    expect(deps.ledger.pending).toBe(h.native.sessionsPending)
    expect(deps.ledger.ack).toBe(h.native.sessionsAck)
    expect(deps.ledger.clear).toBe(h.native.sessionsClear)
    expect(typeof deps.watchSessions).toBe('function')
    expect(typeof deps.watchPopover).toBe('function')
    expect(typeof deps.notify).toBe('function')
  })

  it('a 401 anywhere goes back to sign-in with Token no longer valid', async () => {
    await signedIn()
    const { fetchImpl } = fakeServer(() => ({
      status: 401,
      body: { error: { code: 'unauthorized', message: 'x' } },
    }))
    await act(async () => {
      await createClient('https://hupomnemata.fly.dev', 'tok', fetchImpl).get('/api/v1/me').catch(() => {})
    })
    expect(await screen.findByText('Token no longer valid')).toBeInTheDocument()
    expect(h.clearToken).toHaveBeenCalled()
  })

  it('signed out: Quit quits at once', async () => {
    h.session = { user: null, loading: false }
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Quit' }))
    await waitFor(() => expect(h.native.quitApp).toHaveBeenCalledTimes(1))
  })

  it('the popover only hands the ledger commands to the sync (P7)', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8')
    // Named once in the import and once in the ledger passed to the sync.
    expect(app.match(/sessionsAck/g)).toHaveLength(2)
    expect(app.match(/sessionsClear/g)).toHaveLength(2)
    expect(app).toMatch(/ledger: \{ pending: sessionsPending, ack: sessionsAck, clear: sessionsClear \}/)
  })
})

describe('menubar App — site blocking (chunk 99, D20)', () => {
  const DISABLED = {
    enabled: false,
    ids: [],
    names: [],
    domains: [],
    focus: [],
    starts: [],
    ends: [],
    limits: [],
    midnights: midnightsFrom(new Date()),
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    localStorage.clear()
    for (const f of Object.values(h.native)) f.mockClear()
    h.popover.clear()
    h.pomodoro.clear()
  })

  const configured = () =>
    h.native.blockerConfigure.mock.calls.filter(
      (c) => (c[0] as { enabled: boolean }).enabled,
    ).length

  const GROUP = {
    id: 'g1',
    name: 'News',
    domains: ['example.com'],
    enabled: true,
    blockInFocus: true,
    blockOnSchedule: false,
    dailyLimitOn: false,
    scheduleDays: [6, 7],
    scheduleFrom: '09:00',
    scheduleTo: '17:00',
    dailyLimitMinutes: 30,
    position: 1,
    createdAt: 1,
    updatedAt: 1,
  }
  const reads = () => h.apiCalls.filter((c) => c === 'GET /api/v1/block-groups').length
  const serve = (groups: unknown[] | number) => {
    h.api = (path, method) => {
      if (path === '/api/v1/me') return { body: { user: { id: 'u1' } } }
      if (path === '/api/v1/block-groups' && method === 'GET') {
        return typeof groups === 'number'
          ? { status: groups, body: { error: { code: 'x', message: 'x' } } }
          : { body: { blockGroups: groups } }
      }
      return undefined
    }
  }
  const sentIds = () =>
    h.native.blockerConfigure.mock.calls.map((c) => (c[0] as { ids: string[] }).ids)

  it('sign-in reads the groups, caches them and sends their rules (P8)', async () => {
    serve([GROUP])
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(sentIds()).toContainEqual(['g1']))
    const cached = JSON.parse(localStorage.getItem('hup:mb:block-groups')!)
    expect(cached.owner).toBe('u1')
    expect(cached.groups[0].scheduleDays).toEqual([0, 6])
    expect(h.native.blockerConfigure).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, domains: [['example.com']] }),
    )
  })

  it('a failed read (offline, 500) sends the cached list', async () => {
    serve([GROUP])
    h.session = { user: { id: 'u1' }, loading: false }
    const { unmount } = render(<App />)
    await waitFor(() => expect(sentIds()).toContainEqual(['g1']))
    unmount()
    h.native.blockerConfigure.mockClear()
    serve(500)
    render(<App />)
    await waitFor(() => expect(reads()).toBeGreaterThan(1))
    await waitFor(() => expect(sentIds()).toContainEqual(['g1']))
    expect(sentIds().every((ids) => ids.length === 0 || ids[0] === 'g1')).toBe(true)
  })

  it('reads again on each show and every 5 minutes', async () => {
    serve([GROUP])
    const every = vi.spyOn(globalThis, 'setInterval')
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(reads()).toBeGreaterThan(0))
    await act(async () => {})
    const launched = reads()
    show()
    await waitFor(() => expect(reads()).toBeGreaterThan(launched))
    await act(async () => {})
    const before = reads()
    const tick = every.mock.calls.find((c) => c[1] === 5 * 60 * 1000)![0] as () => void
    await act(async () => tick())
    await waitFor(() => expect(reads()).toBe(before + 1))
    every.mockRestore()
  })

  it('a 401 on the read signs out', async () => {
    serve(401)
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(h.clearToken).toHaveBeenCalled())
    await waitFor(() => expect(h.native.blockerConfigure).toHaveBeenCalledWith(DISABLED))
  })

  it('the enabled switch patches, then reads again', async () => {
    serve([GROUP])
    const base = h.api!
    h.api = (path, method) =>
      method === 'PATCH' && path === '/api/v1/block-groups/g1'
        ? { body: { ...GROUP, enabled: false } }
        : base(path, method)
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    fireEvent.click(await screen.findByRole('switch', { name: 'News' }))
    await waitFor(() => expect(h.apiCalls).toContain('PATCH /api/v1/block-groups/g1'))
    const at = h.apiCalls.indexOf('PATCH /api/v1/block-groups/g1')
    await waitFor(() =>
      expect(h.apiCalls.slice(at + 1)).toContain('GET /api/v1/block-groups'),
    )
  })

  it('each show and each pomodoro event sends them again', async () => {
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(configured()).toBeGreaterThan(0))
    await act(async () => {})
    const before = configured()
    // A show is also a refresher tick, so it may send twice.
    show()
    await waitFor(() => expect(configured()).toBeGreaterThan(before))
    await act(async () => {})
    const afterShow = configured()
    await act(async () => {
      for (const on of h.pomodoro) on()
    })
    await waitFor(() => expect(configured()).toBe(afterShow + 1))
  })

  it('signed out sends the disabled configuration', async () => {
    h.session = { user: null, loading: false }
    render(<App />)
    await waitFor(() =>
      expect(h.native.blockerConfigure).toHaveBeenCalledWith(DISABLED),
    )
  })

  it('Sign out lifts every block and clears the cached groups', async () => {
    serve([GROUP])
    h.session = { user: { id: 'u1' }, loading: false }
    render(<App />)
    await waitFor(() => expect(sentIds()).toContainEqual(['g1']))
    expect(localStorage.getItem('hup:mb:block-groups')).not.toBeNull()
    h.native.blockerConfigure.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() =>
      expect(h.native.blockerConfigure).toHaveBeenCalledWith(DISABLED),
    )
    await waitFor(() => expect(localStorage.getItem('hup:mb:block-groups')).toBeNull())
  })
})

describe('menubar App — the allowance warning (chunk 100, D16)', () => {
  const DUE = {
    status: 'due',
    dueAt: Date.now(),
    startedAt: null,
    endsAt: null,
    length: 5,
    pauseSpotify: true,
    nextDueAt: null,
  }
  const stateWith = (warning: unknown) => ({
    enabled: true,
    active: false,
    browsers: [],
    usage: [{ id: 'g1', usedMinutes: 25, limitMinutes: 30 }],
    warning,
  })
  const WARNING = { id: 'g1', name: 'Social', minutesLeft: 5 }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    localStorage.clear()
    for (const f of Object.values(h.native)) f.mockClear()
    h.popover.clear()
    h.pomodoro.clear()
    h.blocker.clear()
    h.listGroups.mockReset()
    h.listGroups.mockResolvedValue([])
    h.session = { user: { id: 'u1' }, loading: false }
  })
  afterEach(() => {
    h.native.meditationConfigure.mockResolvedValue(null)
    h.native.blockerState.mockResolvedValue(null)
  })

  const follows = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const panel = () => screen.queryByRole('region', { name: 'Allowance warning' })

  it('no panel without a warning', async () => {
    h.native.blockerState.mockResolvedValue(stateWith(null))
    render(<App />)
    await screen.findByRole('region', { name: 'Focus' })
    await act(async () => {})
    expect(panel()).toBeNull()
  })

  it('sits under the meditation panel and above the focus header, on both tabs', async () => {
    h.native.meditationConfigure.mockResolvedValue(DUE)
    h.native.blockerState.mockResolvedValue(stateWith(WARNING))
    render(<App />)
    const warn = await screen.findByRole('region', { name: 'Allowance warning' })
    expect(warn).toHaveTextContent('5 minutes left for Social today')
    const med = await screen.findByRole('region', { name: 'Meditation reminder' })
    const focus = screen.getByRole('region', { name: 'Focus' })
    expect(follows(med, warn)).toBe(true)
    expect(follows(warn, focus)).toBe(true)
    // The other tab: still there, in the same place.
    fireEvent.click(screen.getByRole('tab', { name: /Scratchpad/ }))
    expect(screen.getByRole('tab', { name: /Scratchpad/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(follows(med, panel()!)).toBe(true)
    expect(follows(panel()!, screen.getByRole('region', { name: 'Focus' }))).toBe(true)
  })

  it('stays in Settings, under the meditation panel', async () => {
    h.native.meditationConfigure.mockResolvedValue(DUE)
    h.native.blockerState.mockResolvedValue(stateWith(WARNING))
    render(<App />)
    await screen.findByRole('region', { name: 'Allowance warning' })
    const med = await screen.findByRole('region', { name: 'Meditation reminder' })
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    const settings = screen.getByRole('region', { name: 'Settings' })
    expect(follows(med, panel()!)).toBe(true)
    expect(follows(panel()!, settings)).toBe(true)
  })

  it('arrives with the shell\'s `blocker` event and goes when it clears', async () => {
    render(<App />)
    await screen.findByRole('region', { name: 'Focus' })
    await waitFor(() => expect(h.blocker.size).toBeGreaterThan(0))
    expect(panel()).toBeNull()
    act(() => {
      for (const on of h.blocker) on(stateWith(WARNING))
    })
    expect(panel()).toHaveTextContent('5 minutes left for Social today')
    act(() => {
      for (const on of h.blocker) on(stateWith(null))
    })
    expect(panel()).toBeNull()
  })

  it('OK dismisses it in the shell', async () => {
    h.native.blockerState.mockResolvedValue(stateWith(WARNING))
    render(<App />)
    await screen.findByRole('region', { name: 'Allowance warning' })
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(h.native.blockerDismissWarning).toHaveBeenCalledTimes(1)
    expect(panel()).toBeNull()
  })

  it('signed out there is no panel', async () => {
    h.session = { user: null, loading: false }
    h.native.blockerState.mockResolvedValue(stateWith(WARNING))
    render(<App />)
    await act(async () => {})
    expect(panel()).toBeNull()
  })
})
