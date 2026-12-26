/*
 * Menu bar popover (chunk 91; OpenTodo since Hupomnemata P6): sign-in with a
 * server URL and an API token, then the focus header (chunk 94) over two
 * tabs — the Today list and the scratchpad (chunk 93), which ⌥H opens from
 * anywhere — and the Sound section (chunk 95) under them. A meditation
 * reminder (chunk 96) sits above it all while one is showing. The Stretch
 * row (`StretchRow.tsx`) sits under the focus header and the Breathe row. The footer's
 * Settings button (chunk 97) swaps everything under that reminder for the
 * Settings view. Since P7 a focus is the server's running time entry while
 * it runs, and finished sessions in the shell's ledger are written to the
 * server (`sessionSync.ts`).
 */
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { flushSync } from 'react-dom'
import { toast, Toaster } from 'sonner'

import {
  createBlockerSync,
  disabledConfig,
  type BlockerWarning,
} from './blocker'
import { readBlockerPrefs } from './blockerPrefs'
import {
  createCheckOff,
  UNDO_MS,
  type CheckOff,
  type CheckOffState,
} from './checkOff'
import AllowancePanel from './AllowancePanel'
import { BreatheRow } from './BreatheLength'
import FocusHeader from './FocusHeader'
import { createHotkeys } from './hotkeys'
import { loadToday, type TodaySource } from './loadToday'
import { createMeditation } from './meditation'
import MeditationPanel from './MeditationPanel'
import {
  blockerCheck,
  blockerConfigure,
  blockerDismissWarning,
  blockerState,
  hidePopover,
  meditationConfigure,
  meditationEnd,
  meditationSkip,
  meditationSnooze,
  meditationStart,
  meditationState,
  openAutomationSettings,
  openDashboard,
  pomodoroConfigure,
  pomodoroExtend,
  pomodoroPause,
  pomodoroResume,
  pomodoroSkip,
  pomodoroStart,
  pomodoroState,
  pomodoroStop,
  popoverIsShown,
  quitApp,
  registerShortcut,
  sessionsAck,
  sessionsClear,
  sessionsPending,
  setPopoverHeight,
  setTrayTitle,
  showPopover,
  soundConfigure,
  unregisterShortcut,
  watchBlocker,
  watchMeditation,
  watchPomodoro,
  watchPopover,
  watchSessions,
} from './native'
import { createPomodoro } from './pomodoro'
import PopoverTabs from './PopoverTabs'
import { saveTab } from './prefs'
import { createRefresher } from './refresher'
import { createSessionSync, SETTLE_MS } from './sessionSync'
import {
  createGroup,
  createGroupsStore,
  deleteGroup,
  patchGroup,
  REREAD_MS,
} from './ot/blockGroups'
import { createClient, DEFAULT_SERVER, onUnauthorized, type Client, type Me } from './ot/client'
import { clearToken, readToken, saveToken } from './ot/keychain'
import {
  clearAccountData,
  readAccountPrefs,
  readServer,
  refreshAccountPrefs,
  saveServer,
} from './ot/prefs'
import { sendScratch, type ScratchResult } from './ot/scratch'
import { deviceZone, hhmmOf, logicalDay, type OtTask } from './ot/today'
import Scratchpad from './ScratchpadTab'
import SettingsView, { type BlockingBackend } from './SettingsView'
import SignIn, { EXPIRED_MESSAGE } from './SignIn'
import { presetFor } from './sound'
import { readSoundPrefs } from './soundPrefs'
import SoundSection from './SoundSection'
import StretchRow from './StretchRow'
import {
  nextTheme,
  readTheme,
  saveTheme,
  THEME_LABEL,
  watchSystemTheme,
  type ThemeChoice,
} from './theme'
import TodayList from './TodayList'
import { applyOptimistic, type TodayView } from './todayView'

type TodayState = {
  view: TodayView | null
  offline: boolean
  failed: boolean
}

const NOT_LOADED: TodayState = {
  view: null,
  offline: false,
  failed: false,
}

type Loaded = { account: number } & TodayState

/** Who is signed in: one `account` number per sign-in. */
type Auth =
  | { phase: 'loading' }
  | { phase: 'out'; notice: string | null }
  | { phase: 'in'; account: number; server: string; client: Client }

/**
 * One signed-in account's popover state: the Today refresher and the
 * check-off controller (chunk 92), built together so a check-off can
 * refresh the list and the list keeps what was checked off here. Building
 * it starts nothing; `start` does, and its cleanup stops it.
 */
function createSession(
  account: number,
  client: Client,
  onLoaded: (l: Loaded) => void,
  onTick: () => void = () => {},
) {
  let cancelled = false
  const source: TodaySource = { client, me: null }
  let tasks: readonly OtTask[] = []
  let keepOpen = false
  const checkOff: CheckOff = createCheckOff({
    client,
    tasks: () => tasks,
    keepOpenSubtasks: () => keepOpen,
    refresh: () => refresher.refresh(),
    offerUndo: (title, undo) =>
      toast(`Completed: ${title}`, {
        duration: UNDO_MS,
        action: { label: 'Undo', onClick: undo },
      }),
    showError: (message) => toast.error(message),
  })
  let last: Loaded = { account, ...NOT_LOADED }
  const refresher = createRefresher(async () => {
    // Site blocking (chunk 99, D20): the rules ride the same tick.
    onTick()
    try {
      const r = await loadToday(source, checkOff.getState().kept)
      if (cancelled) return
      tasks = r.tasks
      keepOpen = r.me.keepOpenSubtasks
      last = { account, view: r.view, offline: r.offline, failed: false }
      onLoaded(last)
      setTrayTitle(r.view.trayTitle)
    } catch (e) {
      console.error('menubar: Today load failed', e instanceof Error ? e.message : e)
      if (cancelled) return
      last = { ...last, failed: true }
      onLoaded(last)
    }
  })
  return {
    account,
    client,
    checkOff,
    refresh: () => refresher.refresh(),
    /** Restartable (StrictMode runs effects twice): stop pauses, never disposes. */
    start() {
      cancelled = false
      // One load at start, shown or not, so the tray carries the count
      // before the popover is first opened.
      void refresher.refresh()
      const unwatch = watchPopover(refresher.setShown)
      return () => {
        cancelled = true
        unwatch()
        refresher.setShown(false)
      }
    },
  }
}

const IDLE: CheckOffState = {
  optimistic: new Map(),
  kept: new Set(),
}
const idleSubscribe = () => () => {}
const idleState = () => IDLE

/**
 * The scratchpad hotkey (D6): hide the popover if it is shown; otherwise
 * switch to Scratchpad and focus the pad (committed synchronously, before
 * the window appears), then ask the shell to show it under the tray icon.
 */
async function toggleScratchpad(bump: () => void) {
  try {
    if (await popoverIsShown()) {
      hidePopover()
      return
    }
    saveTab('scratchpad')
    flushSync(bump)
    await showPopover()
  } catch (e) {
    console.error('menubar: hotkey toggle failed', e)
  }
}

let nextAccount = 1

export default function App() {
  const [auth, setAuth] = useState<Auth>({ phase: 'loading' })
  const loading = auth.phase === 'loading'
  // One number per sign-in: what every per-account memo below keys on.
  const userId = auth.phase === 'in' ? auth.account : null
  const client = auth.phase === 'in' ? auth.client : null
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  // Start: the stored server and the Keychain's token. Checked by the first
  // Today read; a 401 there comes back through `onUnauthorized`.
  useEffect(() => {
    let live = true
    readToken()
      .then((token) => {
        if (!live) return
        const server = readServer()
        setAuth(
          token && server
            ? { phase: 'in', account: nextAccount++, server, client: createClient(server, token) }
            : { phase: 'out', notice: null },
        )
      })
      .catch((e: unknown) => {
        console.error('menubar: keychain not read', e instanceof Error ? e.message : e)
        if (live) setAuth({ phase: 'out', notice: null })
      })
    return () => {
      live = false
    }
  }, [])

  // Any 401: the token is gone or revoked. Forget it and ask again.
  useEffect(
    () =>
      onUnauthorized(() => {
        void clearToken().catch((e: unknown) =>
          console.error('menubar: keychain not cleared', e instanceof Error ? e.message : e),
        )
        clearAccountData()
        setAuth((a) => (a.phase === 'in' ? { phase: 'out', notice: EXPIRED_MESSAGE } : a))
      }),
    [],
  )

  async function signedIn(server: string, token: string, _me: Me) {
    await saveToken(token)
    saveServer(server)
    const c = createClient(server, token)
    // The day boundary and focus settings, read at sign-in (contract item 5).
    await refreshAccountPrefs(c, Date.now(), true).catch((e: unknown) =>
      console.error('menubar: preferences not read', e instanceof Error ? e.message : e),
    )
    setAuth({ phase: 'in', account: nextAccount++, server, client: c })
  }
  // Block groups from the server (P8): one read at a time, the last list
  // cached for when the server cannot be reached.
  const groups = useMemo(
    () =>
      userId && client
        ? createGroupsStore(client, async () => (await client.get<Me>('/api/v1/me')).user.id)
        : null,
    [userId, client],
  )
  // Site blocking (chunk 99, D19/D20): the rules go to the shell, signed in
  // only. Each sync reads the groups again.
  const blocker = useMemo(
    () =>
      groups
        ? createBlockerSync({
            listGroups: groups.read,
            configure: blockerConfigure,
            enabled: () => readBlockerPrefs().enabled,
          })
        : null,
    [groups],
  )
  useEffect(() => () => blocker?.stop(), [blocker])
  const session = useMemo(
    () =>
      userId && client
        ? createSession(userId, client, setLoaded, () => void blocker?.sync())
        : null,
    // `blocker` is memoized on `userId` too, so this is one session per sign-in.
    [userId, client, blocker],
  )
  useEffect(() => session?.start(), [session])
  const co = useSyncExternalStore(
    session?.checkOff.subscribe ?? idleSubscribe,
    session?.checkOff.getState ?? idleState,
  )
  // Another account's list is never shown: state is keyed by user.
  const today: TodayState =
    loaded && loaded.account === userId ? loaded : NOT_LOADED
  const popRef = useRef<HTMLDivElement | null>(null)
  const [theme, setTheme] = useState<ThemeChoice>(readTheme)
  // Bumped by the hotkey: forces the Scratchpad tab and focuses the pad.
  const [forceScratch, setForceScratch] = useState(0)
  // The Settings view (chunk 97, D1). Closed by Done, Esc, the popover
  // hiding and ⌥H; closing remounts the Sound section, which rereads.
  const [settings, setSettings] = useState(false)
  const closeSettings = useCallback(() => setSettings(false), [])
  // The pomodoro (chunk 94): the shell owns the timer; this holds its last
  // snapshot and sends commands.
  const [pomodoro] = useState(() =>
    createPomodoro({
      state: pomodoroState,
      configure: pomodoroConfigure,
      start: pomodoroStart,
      pause: pomodoroPause,
      resume: pomodoroResume,
      extend: pomodoroExtend,
      skip: pomodoroSkip,
      stop: pomodoroStop,
      watch: watchPomodoro,
    }),
  )
  const pomo = useSyncExternalStore(pomodoro.subscribe, pomodoro.getState)
  // Meditation (chunk 96): the shell owns the reminder clock and the
  // session; this computes the due times and sends commands.
  const [meditation] = useState(() =>
    createMeditation({
      state: meditationState,
      configure: meditationConfigure,
      start: meditationStart,
      snooze: meditationSnooze,
      skip: meditationSkip,
      end: meditationEnd,
      watch: watchMeditation,
    }),
  )
  const [hotkeys] = useState(() =>
    createHotkeys(
      { register: registerShortcut, unregister: unregisterShortcut },
      {
        scratchpad: () =>
          void toggleScratchpad(() => {
            setSettings(false)
            setForceScratch((n) => n + 1)
          }),
        // Start or pause focus (D10); never opens the popover. While a
        // breathing session runs it does nothing (chunk 96, D8).
        focus: () => void meditation.unlessRunning(() => pomodoro.toggle()),
        // A breathing session now, due or not (chunk 96, D8).
        meditate: () => void meditation.hotkey(),
      },
    ),
  )
  const hk = useSyncExternalStore(hotkeys.subscribe, hotkeys.getState)
  useEffect(() => {
    void hotkeys.start()
    return () => void hotkeys.stop()
  }, [hotkeys])
  // Sessions on the server (P7): the live focus and the ledger drain, one
  // per sign-in.
  const sync = useMemo(
    () =>
      userId && client
        ? createSessionSync({
            client,
            pomodoro,
            ledger: { pending: sessionsPending, ack: sessionsAck, clear: sessionsClear },
            watchSessions,
            watchPopover,
            notify: (message) => toast(message),
          })
        : null,
    [userId, client, pomodoro],
  )
  useEffect(() => sync?.start(), [sync])
  // A prefs read may have changed the account's pomodoro lengths.
  useEffect(() => {
    if (loaded) void pomodoro.syncConfig()
  }, [loaded, pomodoro])

  async function send(text: string): Promise<ScratchResult> {
    if (!session) throw new Error('signed out')
    const r = await sendScratch(text, {
      client: session.client,
      clock: () => {
        const ms = Date.now()
        return {
          ms,
          today: logicalDay(ms, readAccountPrefs().dayStart),
          now: hhmmOf(new Date(ms)),
        }
      },
    })
    // A `p1` or `today` line belongs in Today at once; the tray follows.
    if (r.sent > 0) void session.refresh()
    return r
  }

  // Hidden: the Settings view closes (D1).
  useEffect(
    () =>
      watchPopover((shown) => {
        if (!shown) setSettings(false)
      }),
    [],
  )

  useEffect(() => pomodoro.start(), [pomodoro])
  useEffect(() => meditation.start(), [meditation])
  // Site blocking (chunk 99, D20): each show and each pomodoro event sends
  // the rules again — the hidden web view is suspended, so these and the
  // refresher tick are when a dashboard change reaches the Mac.
  useEffect(() => {
    if (!blocker) return
    const offShown = watchPopover((shown) => {
      if (shown) void blocker.sync()
    })
    const offPomo = watchPomodoro(() => void blocker.sync())
    // Every 5 minutes, shown or not, while the web view runs (P8).
    const every = setInterval(() => void blocker.sync(), REREAD_MS)
    return () => {
      offShown()
      offPomo()
      clearInterval(every)
    }
  }, [blocker])
  // The daily allowance's five-minute warning (chunk 100, D16): the shell
  // counts and drops the panel; this holds the last warning it sent. Read
  // again on each show, as the hidden web view is suspended.
  const [warning, setWarning] = useState<BlockerWarning | null>(null)
  useEffect(() => {
    if (!blocker) return
    let live = true
    const read = () =>
      void blockerState()
        .then((s) => {
          if (live && s) setWarning(s.warning ?? null)
        })
        .catch((e: unknown) => console.error('menubar: blocker state not read', e))
    read()
    const offState = watchBlocker((s) => {
      if (live) setWarning(s.warning ?? null)
    })
    const offShown = watchPopover((shown) => {
      if (shown) read()
    })
    return () => {
      live = false
      offState()
      offShown()
    }
  }, [blocker])
  function dismissWarning() {
    setWarning(null)
    void blockerDismissWarning().catch((e: unknown) =>
      console.error('menubar: warning not dismissed', e),
    )
  }
  const blocking = useMemo<BlockingBackend | undefined>(() => {
    if (!blocker || !groups || !client) return undefined
    // Each write is followed by a read, which sends the rules to the shell.
    async function after<T>(write: (userId: string) => Promise<T>): Promise<T> {
      const out = await write(await groups!.owner())
      void blocker!.sync()
      return out
    }
    return {
      listGroups: groups.read,
      cachedGroups: groups.cached,
      setGroupEnabled: (id, enabled) => after((u) => patchGroup(client, u, id, { enabled })),
      createGroup: (input, key) => after((u) => createGroup(client, u, input, key)),
      updateGroup: (id, input) => after((u) => patchGroup(client, u, id, input)),
      deleteGroup: (id) => after(() => deleteGroup(client, id)),
      state: blockerState,
      check: blockerCheck,
      watch: watchBlocker,
      openAutomation: openAutomationSettings,
      sync: () => blocker.sync(),
    }
  }, [blocker, groups, client])
  // Every show sends the next 14 days of due times again (chunk 96, D2).
  useEffect(
    () =>
      watchPopover((shown) => {
        if (shown) void meditation.shown()
      }),
    [meditation],
  )

  // Signed in: the stored settings go to the shell (D7). Signed out: any
  // session ends (D11) and the tray falls back to the empty idle title.
  useEffect(() => {
    if (loading) return
    if (userId) {
      void pomodoro.signedIn()
      // Sound (chunk 95, D11): play on focus or not, and the preset.
      const sound = readSoundPrefs()
      // His own playlist behind the preset, if he set one (chunk 97, D5).
      void soundConfigure(sound.auto, presetFor(sound, sound.preset).uri)
      // Meditation (chunk 96, D2): reminders run only while signed in.
      void meditation.signedIn()
      // Site blocking (chunk 99): the rules, once the rest is set up.
      void blocker?.sync()
    } else {
      // Site blocking (chunk 99, D7): signed out lifts every block.
      void blockerConfigure(disabledConfig()).catch((e: unknown) =>
        console.error('menubar: blocker not cleared', e),
      )
      // The stop and the end can each put one last session in the ledger;
      // sign-out has drained it already, and a 401 leaves it for the next
      // sign-in of the same account.
      void Promise.allSettled([pomodoro.signedOut(), meditation.signedOut()])
    }
  }, [loading, userId, pomodoro, meditation, blocker])

  // Quit and Sign out first stop the focus and end the breathing, so a
  // session still running reaches the ledger (60 s or more, as always).
  async function stopRunning() {
    await Promise.allSettled([pomodoro.signedOut(), meditation.signedOut()])
  }
  async function quit() {
    await stopRunning()
    // The focus's segment closed and the session written, 5 s at most.
    await sync?.settle(SETTLE_MS)
    quitApp()
  }
  async function signOut() {
    blocker?.stop()
    await Promise.allSettled([stopRunning(), blockerConfigure(disabledConfig())])
    // One drain before the token goes (5 s at most); what is left stays in
    // the ledger for the next sign-in.
    await sync?.settle(SETTLE_MS)
    try {
      await clearToken()
    } catch (e) {
      console.error('menubar: keychain not cleared', e instanceof Error ? e.message : e)
    }
    clearAccountData()
    setAuth({ phase: 'out', notice: null })
  }

  useEffect(() => watchSystemTheme(theme), [theme])

  function chooseTheme(next: ThemeChoice) {
    saveTheme(next)
    setTheme(next)
  }

  const view =
    today.view && applyOptimistic(today.view, co.optimistic)

  // The tray follows a check-off at once, before the refresh lands.
  useEffect(() => {
    if (view) setTrayTitle(view.trayTitle)
  }, [view])

  // Signed out: the tray shows no count.
  useEffect(() => {
    if (!loading && !userId) setTrayTitle('')
  }, [loading, userId])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // The pad handles its own Esc (and marks it handled).
      if (e.key === 'Escape' && !e.defaultPrevented) hidePopover()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The window is as tall as its content (the shell clamps it).
  useEffect(() => {
    const el = popRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const report = () =>
      setPopoverHeight(Math.ceil(el.getBoundingClientRect().height))
    const observer = new ResizeObserver(report)
    observer.observe(el)
    report()
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={popRef} className="mb-pop">
      {loading ? (
        <div className="mb-sec">
          <p className="mb-empty">Loading…</p>
        </div>
      ) : userId ? (
        <>
          <MeditationPanel
            meditation={meditation}
            hotkey={hk.bound.meditate}
            hotkeyError={hk.failed.meditate ?? null}
          />
          <AllowancePanel warning={warning} onDismiss={dismissWarning} />
          {settings ? (
            <SettingsView
              pomodoro={pomodoro}
              meditation={meditation}
              hotkeys={hotkeys}
              theme={theme}
              onTheme={chooseTheme}
              onDone={closeSettings}
              blocking={blocking}
              onOpenFocusSettings={
                auth.phase === 'in' ? () => openDashboard(`${auth.server}/settings/general/focus`) : undefined
              }
            />
          ) : (
            <>
              <FocusHeader
                pomodoro={pomodoro}
                timeZone={deviceZone()}
                hotkeyError={hk.failed.focus ?? null}
              />
              <BreatheRow meditation={meditation} />
              <StretchRow />
              <PopoverTabs
                todayCount={view ? `${view.done}/${view.total}` : null}
                forceScratch={forceScratch}
                today={
                  <TodayList
                    view={view}
                    offline={today.offline}
                    failed={today.failed}
                    onToggle={(row) => void session?.checkOff.toggle(row.task)}
                    focus={{
                      phase: pomo.snapshot.phase,
                      paused: pomo.snapshot.paused,
                      taskId: pomo.snapshot.task?.id ?? null,
                    }}
                    onFocus={(row) =>
                      void pomodoro.startFocus({ id: row.id, title: row.title })
                    }
                  />
                }
                scratchpad={
                  <Scratchpad
                    send={send}
                    hotkeyError={hk.failed.scratchpad ?? null}
                    focusSeq={forceScratch}
                    onHide={hidePopover}
                  />
                }
              />
              <SoundSection />
            </>
          )}
        </>
      ) : (
        <SignIn
          initialServer={readServer()}
          notice={auth.phase === 'out' ? auth.notice : null}
          onSignedIn={signedIn}
        />
      )}
      <footer className="mb-foot">
        <button
          type="button"
          className="mb-foot-btn"
          onClick={() =>
            openDashboard(auth.phase === 'in' ? auth.server : (readServer() ?? DEFAULT_SERVER))
          }
        >
          Open Hupomnemata
        </button>
        <span className="mb-sp" />
        {userId ? (
          <>
            {/* Signed in, Theme lives in Settings › General (D3). */}
            <button
              type="button"
              className="mb-foot-btn"
              aria-expanded={settings}
              onClick={() => setSettings((open) => !open)}
            >
              Settings
            </button>
            <button
              type="button"
              className="mb-foot-btn"
              onClick={() => void signOut()}
            >
              Sign out
            </button>
          </>
        ) : (
          <button
            type="button"
            className="mb-foot-btn"
            onClick={() => chooseTheme(nextTheme(theme))}
            aria-label={`Theme: ${THEME_LABEL[theme]}. Change theme`}
            title="Auto follows macOS"
          >
            Theme: {THEME_LABEL[theme]}
          </button>
        )}
        <button type="button" className="mb-foot-btn" onClick={() => void quit()}>
          Quit
        </button>
      </footer>
      {/* The Undo and error toasts. Top of the popover: the window is only
          as tall as its content. */}
      <Toaster
        theme={theme === 'auto' ? 'system' : theme}
        position="top-center"
        offset={8}
        closeButton
        // sonner's default 356 px is wider than the 340 px popover.
        style={{ '--width': '316px' } as CSSProperties}
      />
    </div>
  )
}
