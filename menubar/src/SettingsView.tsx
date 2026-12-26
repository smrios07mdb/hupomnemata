/*
 * The Settings view (chunk 97). It takes the popover body's place under the
 * meditation panel while open, signed in only, and edits the per-Mac
 * settings already stored under `hup:mb:*` plus the two that have no key:
 * hotkey bindings and open at login. Every change saves at once.
 *
 * Sections, in order (D2): Focus, Sound, Stretch, Meditation, Blocking (chunk 99,
 * when a blocking backend is given), Hotkeys, General. The
 * body scrolls inside the popover's 852 pt cap.
 *
 * Esc closes the view (and is marked handled, so the popover stays) — unless
 * a hotkey row is recording, where it cancels the recording.
 */
import {
  type MutableRefObject,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'

import type { BlockGroup } from './lib/blockGroups'
import { ruleSummary } from './lib/blockGroups'
import { ApiError } from './ot/client'
import { newGroupKey, type GroupInput } from './ot/blockGroups'

import BreatheLength from './BreatheLength'
import type { BlockerState, BlockerUsage, BrowserStatus } from './blocker'
import { readBlockerPrefs, saveBlockerPrefs } from './blockerPrefs'
import {
  accelFromEvent,
  ACTION_LABEL,
  hotkeyLabel,
  type HotkeyAction,
  type Hotkeys,
  usedBy,
} from './hotkeys'
import type { Meditation } from './meditation'
import {
  clockMinutes,
  isClockTime,
  readMeditationPrefs,
  type MeditationPrefs,
} from './meditationPrefs'
import {
  loginItemSet,
  loginItemState,
  soundConfigure,
  type LoginItemState,
} from './native'
import type { Pomodoro } from './pomodoro'
import {
  POMODORO_RANGE,
  readPomodoroPrefs,
  type PomodoroConfig,
} from './pomodoroPrefs'
import {
  normalizePlaylist,
  PLAYLIST_SLOTS,
  presetById,
  presetFor,
  type PlaylistSlot,
} from './sound'
import {
  readSoundPrefs,
  saveSoundPrefs,
  validLabel,
  type SoundPrefs,
} from './soundPrefs'
import {
  MINUTES_MAX,
  moveVideo,
  NAME_MAX,
  readStretch,
  saveStretch,
  validMinutes,
  validName,
  videoId,
  type StretchVideo,
} from './stretch'
import { THEME_LABEL, type ThemeChoice } from './theme'

/** The shell's side. Injected so a test or a browser can stand in for it. */
export type SettingsBackend = {
  soundConfigure: (auto: boolean, uri: string | null) => Promise<void>
  loginState: () => Promise<LoginItemState | null>
  loginSet: (on: boolean) => Promise<LoginItemState | null>
}

const NATIVE: SettingsBackend = {
  soundConfigure,
  loginState: loginItemState,
  loginSet: loginItemSet,
}

/**
 * Site blocking's side (chunk 99, D21; P8): the block groups on the server
 * (read, cached, created, edited, deleted), the shell's blocker state, and
 * `sync` to send the rules again after a change here. Injected by App.
 */
export type BlockingBackend = {
  listGroups: () => Promise<BlockGroup[]>
  /** The last list read, without a request. */
  cachedGroups: () => BlockGroup[]
  setGroupEnabled: (id: string, enabled: boolean) => Promise<BlockGroup>
  /** `key` is the form's `Idempotency-Key`, reused when Save is pressed again. */
  createGroup: (input: GroupInput, key: string) => Promise<BlockGroup>
  updateGroup: (id: string, input: GroupInput) => Promise<BlockGroup>
  deleteGroup: (id: string) => Promise<void>
  state: () => Promise<BlockerState | null>
  check: () => Promise<BlockerState | null>
  watch: (onState: (s: BlockerState) => void) => () => void
  openAutomation: () => void
  sync: () => Promise<void>
}

/** A key handler a section lends the view; true when it took the key. */
type KeyGrab = MutableRefObject<((e: KeyboardEvent) => boolean) | null>

export default function SettingsView({
  pomodoro,
  meditation,
  hotkeys,
  theme,
  onTheme,
  onDone,
  backend = NATIVE,
  blocking,
  onOpenFocusSettings,
}: {
  pomodoro: Pomodoro
  meditation: Meditation
  hotkeys: Hotkeys
  theme: ThemeChoice
  onTheme: (choice: ThemeChoice) => void
  onDone: () => void
  backend?: SettingsBackend
  blocking?: BlockingBackend
  /** Opens the server's Settings › Focus, where the lengths are set (P7). */
  onOpenFocusSettings?: () => void
}) {
  const grabRef: KeyGrab = useRef(null)

  // Capture phase on the window: ahead of App's Esc-to-hide listener, and
  // wherever focus is (WebKit does not focus a clicked button).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (grabRef.current?.(e)) return
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        onDone()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onDone])

  return (
    <section className="mb-settings" aria-label="Settings">
      <div className="mb-set-head">
        <h2 className="mb-set-title">Settings</h2>
        <button type="button" className="mb-fbtn mb-fbtn-pri" onClick={onDone}>
          Done
        </button>
      </div>
      <div className="mb-set-body">
        <FocusSettings pomodoro={pomodoro} onOpenServer={onOpenFocusSettings} />
        <SoundSettings configure={backend.soundConfigure} />
        <StretchSettings />
        <MeditationSettings meditation={meditation} />
        {blocking ? <BlockingSettings backend={blocking} /> : null}
        <HotkeySettings hotkeys={hotkeys} grabRef={grabRef} />
        <GeneralSettings theme={theme} onTheme={onTheme} backend={backend} />
      </div>
    </section>
  )
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-sec mb-set-sec" role="group" aria-label={label}>
      <span className="mb-lab">{label}</span>
      <div className="mb-setlist">{children}</div>
    </div>
  )
}

function Switch({
  label,
  on,
  disabled,
  onChange,
}: {
  label: string
  on: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      className="mb-set mb-swrow"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span>{label}</span>
      <span className="mb-sw" aria-hidden="true" />
    </button>
  )
}

function Seg<T extends string | number>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string
  options: ReadonlyArray<{ value: T; text: string }>
  value: T
  disabled?: boolean
  onChange: (v: T) => void
}) {
  return (
    <div className="mb-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.text}
        </button>
      ))}
    </div>
  )
}

/* ---- Focus (D4; read-only since Hupomnemata P7) ---- */

const LENGTHS: ReadonlyArray<{
  key: keyof typeof POMODORO_RANGE
  label: string
}> = [
  { key: 'focus', label: 'Focus' },
  { key: 'short', label: 'Short break' },
  { key: 'long', label: 'Long break' },
  { key: 'every', label: 'Long break after' },
]

function FocusSettings({
  pomodoro,
  onOpenServer,
}: {
  pomodoro: Pomodoro
  onOpenServer?: () => void
}) {
  // The account's lengths, clamped into the shell's ranges; only `compact`
  // is this Mac's.
  const [cfg, setCfg] = useState<PomodoroConfig>(readPomodoroPrefs)

  function setCompact(compact: boolean) {
    setCfg({ ...cfg, compact })
    void pomodoro.saveCompact(compact)
  }

  return (
    <Section label="Focus">
      {LENGTHS.map(({ key, label }) => {
        const v = cfg[key]
        return (
          <div className="mb-set" key={key}>
            <span>{label}</span>
            <span className="mb-val" aria-label={label}>
              {key === 'every' ? `${v} ${v === 1 ? 'session' : 'sessions'}` : `${v} min`}
            </span>
          </div>
        )
      })}
      <div className="mb-set">
        <span className="mb-hint">Set in Hupomnemata › Settings › Focus</span>
        {onOpenServer ? (
          <button type="button" className="mb-fbtn" onClick={onOpenServer}>
            Open
          </button>
        ) : null}
      </div>
      <Switch
        label="Compact menu bar timer"
        on={cfg.compact}
        onChange={setCompact}
      />
    </Section>
  )
}

/* ---- Sound (D5) ---- */

type SlotDraft = { label: string; link: string }

function draftFor(prefs: SoundPrefs, slot: PlaylistSlot): SlotDraft {
  const p = presetFor(prefs, slot)
  return { label: p.label, link: p.uri ?? '' }
}

function SoundSettings({
  configure,
}: {
  configure: SettingsBackend['soundConfigure']
}) {
  const [prefs, setPrefs] = useState<SoundPrefs>(readSoundPrefs)
  const [drafts, setDrafts] = useState(() => {
    const out = {} as Record<PlaylistSlot, SlotDraft>
    for (const slot of PLAYLIST_SLOTS) out[slot] = draftFor(prefs, slot)
    return out
  })

  /** Store, and tell the shell if the playing preset's playlist moved. */
  function commit(next: SoundPrefs, slot: PlaylistSlot) {
    const before = presetFor(prefs, slot).uri
    saveSoundPrefs(next)
    setPrefs(next)
    const after = presetFor(next, slot).uri
    if (next.preset === slot && after !== before) void configure(next.auto, after)
  }

  function edit(slot: PlaylistSlot, change: Partial<SlotDraft>) {
    const d = { ...drafts[slot], ...change }
    setDrafts({ ...drafts, [slot]: d })
    const label = validLabel(d.label)
    const uri = normalizePlaylist(d.link)
    if (!label || !uri) return
    const builtIn = presetById(slot)
    const playlists = { ...prefs.playlists }
    if (label === builtIn.label && uri === builtIn.uri) delete playlists[slot]
    else playlists[slot] = { label, uri }
    commit({ ...prefs, playlists }, slot)
  }

  function reset(slot: PlaylistSlot) {
    const playlists = { ...prefs.playlists }
    delete playlists[slot]
    const next = { ...prefs, playlists }
    setDrafts({ ...drafts, [slot]: draftFor(next, slot) })
    commit(next, slot)
  }

  return (
    <Section label="Sound">
      {PLAYLIST_SLOTS.map((slot) => {
        const d = drafts[slot]
        const builtIn = presetById(slot).label
        const labelBad = validLabel(d.label) === null
        const linkBad = normalizePlaylist(d.link) === null
        return (
          <div className="mb-pl" key={slot}>
            <div className="mb-pl-row">
              <input
                className="mb-in mb-pl-name"
                aria-label={`${builtIn} name`}
                value={d.label}
                maxLength={40}
                aria-invalid={labelBad}
                spellCheck={false}
                onChange={(e) => edit(slot, { label: e.target.value })}
              />
              <input
                className="mb-in mb-pl-link"
                aria-label={`${builtIn} playlist link`}
                placeholder="open.spotify.com/playlist/…"
                value={d.link}
                aria-invalid={linkBad}
                spellCheck={false}
                onChange={(e) => edit(slot, { link: e.target.value })}
              />
              <button
                type="button"
                className="mb-mini"
                aria-label={`Reset ${builtIn}`}
                disabled={!prefs.playlists[slot] && !labelBad && !linkBad &&
                  d.label === builtIn && d.link === (presetById(slot).uri ?? '')}
                onClick={() => reset(slot)}
              >
                Reset
              </button>
            </div>
            {linkBad && d.link.trim() ? (
              <span className="mb-set-err">Not a Spotify playlist link</span>
            ) : null}
          </div>
        )
      })}
      <p className="mb-hint">
        Paste a playlist link from Spotify. Silence stays silent.
      </p>
    </Section>
  )
}

/* ---- Stretch (`hupo-menubar-stretch`) ---- */

type AddDraft = { link: string; name: string; minutes: string }
type AddErrors = Partial<Record<keyof AddDraft, string>>

const EMPTY_VIDEO: AddDraft = { link: '', name: '', minutes: '' }

function StretchSettings() {
  const [videos, setVideos] = useState(readStretch)
  /** The last one removed, and where it was, until the next change. */
  const [removed, setRemoved] = useState<{ video: StretchVideo; at: number } | null>(null)
  const [draft, setDraft] = useState(EMPTY_VIDEO)
  const [errors, setErrors] = useState<AddErrors>({})

  function commit(next: StretchVideo[]) {
    saveStretch(next)
    setVideos(next)
    setRemoved(null)
  }

  function remove(at: number) {
    commit(videos.filter((_, i) => i !== at))
    setRemoved({ video: videos[at], at })
  }

  function add() {
    const id = videoId(draft.link)
    const name = validName(draft.name)
    const minutes = draft.minutes.trim() === '' ? null : Number(draft.minutes)
    const next: AddErrors = {}
    if (!id) next.link = 'Paste a video link from youtube.com or youtu.be, starting https://'
    else if (videos.some((v) => v.id === id)) next.link = 'Already in the list'
    if (!name) next.name = 'Type a name for the video'
    if (minutes !== null && !validMinutes(minutes))
      next.minutes = `Use whole minutes, 1 to ${MINUTES_MAX}, or leave it empty`
    setErrors(next)
    if (Object.keys(next).length || !id || !name) return
    commit([...videos, { id, name, minutes }])
    setDraft(EMPTY_VIDEO)
  }

  const field = (
    key: keyof AddDraft,
    label: string,
    props: { maxLength?: number; inputMode?: 'numeric' },
  ) => (
    <label className="mb-field">
      <span>{label}</span>
      <input
        className="mb-in"
        aria-label={label}
        value={draft[key]}
        aria-invalid={errors[key] ? true : undefined}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        {...props}
        onChange={(e) => {
          setDraft({ ...draft, [key]: e.target.value })
          setErrors({ ...errors, [key]: undefined })
        }}
      />
      {errors[key] ? (
        <span className="mb-set-err" role="alert">
          {errors[key]}
        </span>
      ) : null}
    </label>
  )

  const undo = removed ? (
    <li className="mb-set" key="removed">
      <span className="mb-set-gone">Removed {removed.video.name}</span>
      <button
        type="button"
        className="mb-mini"
        onClick={() => {
          const next = [...videos]
          next.splice(removed.at, 0, removed.video)
          commit(next)
        }}
      >
        Undo
      </button>
    </li>
  ) : null

  const rows = videos.map((v, i) => (
    <li className="mb-set mb-vrow" key={v.id}>
      <span className="mb-video-name" title={v.name}>
        {v.name}
      </span>
      <span className="mb-video-len">{v.minutes === null ? '' : `${v.minutes} min`}</span>
      <span className="mb-vrow-tools">
        <button
          type="button"
          className="mb-x"
          aria-label={`Move ${v.name} up`}
          disabled={i === 0}
          onClick={() => commit(moveVideo(videos, i, -1))}
        >
          ↑
        </button>
        <button
          type="button"
          className="mb-x"
          aria-label={`Move ${v.name} down`}
          disabled={i === videos.length - 1}
          onClick={() => commit(moveVideo(videos, i, 1))}
        >
          ↓
        </button>
        <button type="button" className="mb-x" aria-label={`Remove ${v.name}`} onClick={() => remove(i)}>
          ×
        </button>
      </span>
    </li>
  ))
  if (undo && removed) rows.splice(removed.at, 0, undo)

  return (
    <Section label="Stretch">
      {rows.length ? <ul className="mb-vlist">{rows}</ul> : null}
      <form
        className="mb-vadd"
        aria-label="Add a video"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        {field('link', 'YouTube link', {})}
        {field('name', 'Video name', { maxLength: NAME_MAX })}
        {field('minutes', 'Minutes (optional)', { inputMode: 'numeric' })}
        <button type="submit" className="mb-fbtn">
          Add video
        </button>
      </form>
    </Section>
  )
}

/* ---- Meditation (D6, D7) ---- */

const EVERY = [15, 30, 45, 60, 90, 120, 180, 240]
const HEADS_UP = [0, 2, 5, 10, 15]
const MAX_TIMES = 12
const DAYS = [
  ['S', 'Sunday'],
  ['M', 'Monday'],
  ['T', 'Tuesday'],
  ['W', 'Wednesday'],
  ['T', 'Thursday'],
  ['F', 'Friday'],
  ['S', 'Saturday'],
] as const

/** A stored value outside the list is shown as one more option, not changed. */
function withValue(list: number[], v: number): number[] {
  return list.includes(v) ? list : [...list, v].sort((a, b) => a - b)
}

function hhmm(minutes: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`
}

function MeditationSettings({ meditation }: { meditation: Meditation }) {
  const [prefs, setPrefs] = useState<MeditationPrefs>(readMeditationPrefs)
  // Drafts, so an invalid entry stays on screen without being saved.
  const [win, setWin] = useState({ from: prefs.from, to: prefs.to })
  const [times, setTimes] = useState<string[]>(prefs.times)

  // The length is not this view's: the reminder panel above steps it too.
  function save(next: MeditationPrefs) {
    setPrefs(next)
    void meditation.savePrefs({ ...next, length: readMeditationPrefs().length })
  }

  const winBad =
    isClockTime(win.from) &&
    isClockTime(win.to) &&
    clockMinutes(win.from) >= clockMinutes(win.to)

  function editWindow(change: Partial<typeof win>) {
    const w = { ...win, ...change }
    setWin(w)
    if (!isClockTime(w.from) || !isClockTime(w.to)) return
    if (clockMinutes(w.from) >= clockMinutes(w.to)) return
    save({ ...prefs, from: w.from, to: w.to })
  }

  /** The list as drawn stays in its order; what is stored is sorted, once each. */
  function editTimes(list: string[]) {
    setTimes(list)
    const valid = [...new Set(list.filter(isClockTime))].sort()
    if (valid.length >= 1 && valid.length <= MAX_TIMES) save({ ...prefs, times: valid })
  }

  function addTime() {
    const valid = times.filter(isClockTime).map(clockMinutes)
    const last = valid.length ? Math.max(...valid) : clockMinutes('09:00')
    editTimes([...times, hhmm(Math.min(last + 60, 23 * 60))])
  }

  function toggleDay(day: number) {
    const on = prefs.days.includes(day)
    if (on && prefs.days.length === 1) return
    const days = on
      ? prefs.days.filter((d) => d !== day)
      : [...prefs.days, day].sort((a, b) => a - b)
    save({ ...prefs, days })
  }

  const everyMode = prefs.mode === 'every'

  return (
    <Section label="Meditation">
      <Switch
        label="Reminders"
        on={prefs.enabled}
        onChange={(enabled) => save({ ...prefs, enabled })}
      />
      <div className="mb-set">
        <span>Length</span>
        <BreatheLength meditation={meditation} />
      </div>
      <div className="mb-set">
        <span>Schedule</span>
        <Seg
          label="Schedule"
          options={[
            { value: 'every', text: 'Every' },
            { value: 'times', text: 'Set times' },
          ]}
          value={prefs.mode}
          onChange={(mode) => save({ ...prefs, mode })}
        />
      </div>
      <div
        className={everyMode ? 'mb-set' : 'mb-set mb-dim'}
        data-row="every"
      >
        <span>Every</span>
        <select
          className="mb-in mb-sel"
          aria-label="Every"
          value={prefs.every}
          disabled={!everyMode}
          onChange={(e) => save({ ...prefs, every: Number(e.target.value) })}
        >
          {withValue(EVERY, prefs.every).map((m) => (
            <option key={m} value={m}>
              {m} min
            </option>
          ))}
        </select>
        <span className="mb-set-wrap">
          <input
            type="time"
            className="mb-in mb-time-in"
            aria-label="From"
            value={win.from}
            aria-invalid={winBad}
            disabled={!everyMode}
            onChange={(e) => editWindow({ from: e.target.value })}
          />
          to
          <input
            type="time"
            className="mb-in mb-time-in"
            aria-label="To"
            value={win.to}
            aria-invalid={winBad}
            disabled={!everyMode}
            onChange={(e) => editWindow({ to: e.target.value })}
          />
        </span>
        {winBad ? (
          <span className="mb-set-err">Start must be before end</span>
        ) : null}
      </div>
      <div
        className={everyMode ? 'mb-set mb-dim' : 'mb-set'}
        data-row="times"
      >
        <span>At</span>
        <span className="mb-set-wrap mb-times">
          {times.map((t, i) => (
            <span className="mb-time" key={i}>
              <input
                type="time"
                className="mb-in mb-time-in"
                aria-label={`Time ${i + 1}`}
                value={t}
                disabled={everyMode}
                onChange={(e) =>
                  editTimes(times.map((x, j) => (j === i ? e.target.value : x)))
                }
              />
              {times.length > 1 ? (
                <button
                  type="button"
                  className="mb-x"
                  aria-label={`Remove time ${i + 1}`}
                  disabled={everyMode}
                  onClick={() => editTimes(times.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              ) : null}
            </span>
          ))}
          <button
            type="button"
            className="mb-val mb-add"
            disabled={everyMode || times.length >= MAX_TIMES}
            onClick={addTime}
          >
            + Add
          </button>
        </span>
      </div>
      <div className="mb-set">
        <span>Days</span>
        <div className="mb-days" role="group" aria-label="Days">
          {DAYS.map(([letter, name], day) => {
            const on = prefs.days.includes(day)
            return (
              <button
                key={name}
                type="button"
                className="mb-day"
                aria-label={name}
                aria-pressed={on}
                disabled={on && prefs.days.length === 1}
                onClick={() => toggleDay(day)}
              >
                {letter}
              </button>
            )
          })}
        </div>
      </div>
      <div className="mb-set">
        <span>Heads-up</span>
        <select
          className="mb-in mb-sel"
          aria-label="Heads-up"
          value={prefs.headsUp}
          onChange={(e) => save({ ...prefs, headsUp: Number(e.target.value) })}
        >
          {withValue(HEADS_UP, prefs.headsUp).map((m) => (
            <option key={m} value={m}>
              {m === 0 ? 'None' : `${m} min before`}
            </option>
          ))}
        </select>
      </div>
      <Switch
        label="Pause Spotify during a session"
        on={prefs.pauseSpotify}
        onChange={(pauseSpotify) => save({ ...prefs, pauseSpotify })}
      />
      <p className="mb-hint">Sessions never start on their own. You press Start.</p>
    </Section>
  )
}

/* ---- Blocking (chunk 99, D21) ---- */

const BROWSER_STATUS: Record<BrowserStatus, string> = {
  ok: 'Allowed',
  not_installed: 'Not installed',
  not_running: 'Not running',
  denied: 'Needs permission',
  timeout: "Didn't respond",
  error: "Couldn't be read",
  unknown: 'Checked when a block starts',
}

/** `12 of 30 min today`; once reached, `· blocked until midnight` (chunk 100, D17). */
function usageLine(u: BlockerUsage): string {
  const line = `${u.usedMinutes} of ${u.limitMinutes} min today`
  return u.usedMinutes >= u.limitMinutes ? `${line} · blocked until midnight` : line
}

/** `0 sites`, `1 site`, `2 sites` (P8b). */
function siteCount(n: number): string {
  return n === 1 ? '1 site' : `${n} sites`
}

/** Monday first, as the schedule is read; JS days (0 = Sunday). */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const

/** The form's values; `sites` is the textarea, one site per line. */
type Draft = {
  name: string
  sites: string
  blockInFocus: boolean
  blockOnSchedule: boolean
  scheduleDays: number[]
  scheduleFrom: string
  scheduleTo: string
  dailyLimitOn: boolean
  dailyLimitMinutes: string
}

const NEW_DRAFT: Draft = {
  name: '',
  sites: '',
  blockInFocus: false,
  blockOnSchedule: false,
  scheduleDays: [1, 2, 3, 4, 5],
  scheduleFrom: '09:00',
  scheduleTo: '17:00',
  dailyLimitOn: false,
  dailyLimitMinutes: '30',
}

function draftOf(g: BlockGroup): Draft {
  return {
    name: g.name,
    sites: g.domains.join('\n'),
    blockInFocus: g.blockInFocus,
    blockOnSchedule: g.blockOnSchedule,
    scheduleDays: [...g.scheduleDays],
    scheduleFrom: g.scheduleFrom,
    scheduleTo: g.scheduleTo,
    dailyLimitOn: g.dailyLimitOn,
    dailyLimitMinutes: String(g.dailyLimitMinutes),
  }
}

/** The draft as the server's fields; a minutes value that is no number is sent as is, for the server to refuse. */
function inputOf(d: Draft): Required<Omit<GroupInput, 'enabled'>> {
  const n = Number(d.dailyLimitMinutes)
  return {
    name: d.name,
    domains: d.sites
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    blockInFocus: d.blockInFocus,
    blockOnSchedule: d.blockOnSchedule,
    scheduleDays: [...d.scheduleDays].sort((a, b) => a - b),
    scheduleFrom: d.scheduleFrom,
    scheduleTo: d.scheduleTo,
    dailyLimitOn: d.dailyLimitOn,
    dailyLimitMinutes: d.dailyLimitMinutes.trim() !== '' && Number.isFinite(n) ? n : (d.dailyLimitMinutes as unknown as number),
  }
}

/** Only the fields an edit changed, so a patch leaves the others to whoever wrote them last. */
function changed(before: BlockGroup, input: ReturnType<typeof inputOf>): GroupInput {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(input)) {
    if (JSON.stringify(v) !== JSON.stringify(before[k as keyof BlockGroup])) out[k] = v
  }
  return out as GroupInput
}

/** The server's field names, as the form shows them. */
type FormField = 'name' | 'domains' | 'scheduleDays' | 'schedule' | 'dailyLimitMinutes' | 'form'
const FIELD_OF: Record<string, FormField> = {
  name: 'name',
  domains: 'domains',
  scheduleDays: 'scheduleDays',
  scheduleFrom: 'schedule',
  scheduleTo: 'schedule',
  dailyLimitMinutes: 'dailyLimitMinutes',
}

function errorOf(e: unknown): { field: FormField; message: string } {
  if (e instanceof ApiError && e.status === 400 && e.field && FIELD_OF[e.field]) {
    return { field: FIELD_OF[e.field], message: e.message }
  }
  if (e instanceof ApiError && e.code === 'limit_reached') return { field: 'form', message: e.message }
  if (e instanceof ApiError && e.status === 404) return { field: 'form', message: 'This group was deleted elsewhere.' }
  return { field: 'form', message: 'Not saved. The server could not be reached.' }
}

/**
 * Add or edit one group, inline (P8, D7). A new group's `Idempotency-Key`
 * is made when the form opens and kept, so pressing Save again after a lost
 * answer cannot create the group twice.
 */
function BlockGroupForm({
  group,
  backend,
  onDone,
}: {
  group: BlockGroup | null
  backend: BlockingBackend
  onDone: (next: { saved?: BlockGroup; deleted?: string }) => void
}) {
  const [d, setD] = useState<Draft>(() => (group ? draftOf(group) : NEW_DRAFT))
  const [key] = useState(newGroupKey)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ field: FormField; message: string } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }))
  const errFor = (f: FormField) => (err?.field === f ? err.message : null)
  const label = group ? `Edit ${group.name}` : 'New group'

  async function save() {
    const input = inputOf(d)
    const patch = group ? changed(group, input) : null
    // Nothing to send: the server refuses a patch without a field.
    if (patch && Object.keys(patch).length === 0) return onDone({})
    setBusy(true)
    setErr(null)
    try {
      const saved = group && patch
        ? await backend.updateGroup(group.id, patch)
        : await backend.createGroup(input, key)
      onDone({ saved })
    } catch (e) {
      console.error('menubar: block group not saved', e)
      setErr(errorOf(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!group) return
    setBusy(true)
    setErr(null)
    try {
      await backend.deleteGroup(group.id)
      onDone({ deleted: group.id })
    } catch (e) {
      console.error('menubar: block group not deleted', e)
      setErr(errorOf(e))
      setConfirming(false)
    } finally {
      setBusy(false)
    }
  }

  function toggleDay(day: number) {
    set({
      scheduleDays: d.scheduleDays.includes(day)
        ? d.scheduleDays.filter((x) => x !== day)
        : [...d.scheduleDays, day],
    })
  }

  return (
    <div className="mb-bgform" role="group" aria-label={label}>
      <label className="mb-set">
        <span>Name</span>
        <input
          className="mb-in mb-bg-name"
          aria-label="Name"
          aria-invalid={errFor('name') ? true : undefined}
          value={d.name}
          maxLength={80}
          onChange={(e) => set({ name: e.target.value })}
        />
        {errFor('name') ? <span className="mb-set-err">{errFor('name')}</span> : null}
      </label>
      <div className="mb-set mb-bg-col">
        <span>Sites</span>
        <textarea
          className="mb-in mb-bg-sites"
          aria-label="Sites"
          aria-invalid={errFor('domains') ? true : undefined}
          placeholder="example.com"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={d.sites}
          onChange={(e) => set({ sites: e.target.value })}
        />
        {errFor('domains') ? <span className="mb-set-err">{errFor('domains')}</span> : null}
      </div>
      <Switch label="Block during focus" on={d.blockInFocus} onChange={(on) => set({ blockInFocus: on })} />
      <Switch
        label="Block on a schedule"
        on={d.blockOnSchedule}
        onChange={(on) => set({ blockOnSchedule: on })}
      />
      {d.blockOnSchedule ? (
        <>
          <div className="mb-set">
            <span>Days</span>
            <div className="mb-days" role="group" aria-label="Schedule days">
              {WEEK.map((day) => {
                const [letter, name] = DAYS[day]
                return (
                  <button
                    key={name}
                    type="button"
                    className="mb-day"
                    aria-label={`Block on ${name}`}
                    aria-pressed={d.scheduleDays.includes(day)}
                    onClick={() => toggleDay(day)}
                  >
                    {letter}
                  </button>
                )
              })}
            </div>
            {errFor('scheduleDays') ? <span className="mb-set-err">{errFor('scheduleDays')}</span> : null}
          </div>
          <div className="mb-set">
            <span>Hours</span>
            <span className="mb-set-wrap">
              <input
                type="time"
                className="mb-in mb-time-in"
                aria-label="Block from"
                aria-invalid={errFor('schedule') ? true : undefined}
                value={d.scheduleFrom}
                onChange={(e) => set({ scheduleFrom: e.target.value })}
              />
              <input
                type="time"
                className="mb-in mb-time-in"
                aria-label="Block until"
                aria-invalid={errFor('schedule') ? true : undefined}
                value={d.scheduleTo}
                onChange={(e) => set({ scheduleTo: e.target.value })}
              />
            </span>
            {errFor('schedule') ? <span className="mb-set-err">{errFor('schedule')}</span> : null}
          </div>
        </>
      ) : null}
      <Switch label="Daily allowance" on={d.dailyLimitOn} onChange={(on) => set({ dailyLimitOn: on })} />
      {d.dailyLimitOn ? (
        <label className="mb-set">
          <span>Minutes a day</span>
          <input
            type="number"
            className="mb-in mb-bg-min"
            aria-label="Minutes a day"
            aria-invalid={errFor('dailyLimitMinutes') ? true : undefined}
            min={1}
            max={1440}
            value={d.dailyLimitMinutes}
            onChange={(e) => set({ dailyLimitMinutes: e.target.value })}
          />
          {errFor('dailyLimitMinutes') ? (
            <span className="mb-set-err">{errFor('dailyLimitMinutes')}</span>
          ) : null}
        </label>
      ) : null}
      {errFor('form') ? (
        <p className="mb-set-err" role="alert">
          {errFor('form')}
        </p>
      ) : null}
      {confirming && group ? (
        <div className="mb-set" role="group" aria-label={`Delete ${group.name}?`}>
          <span>{`Delete ${group.name}?`}</span>
          <span className="mb-set-wrap">
            <button type="button" className="mb-fbtn" disabled={busy} onClick={() => void remove()}>
              Delete
            </button>
            <button type="button" className="mb-fbtn" disabled={busy} onClick={() => setConfirming(false)}>
              Keep
            </button>
          </span>
        </div>
      ) : (
        <div className="mb-set">
          {group ? (
            <button type="button" className="mb-fbtn" disabled={busy} onClick={() => setConfirming(true)}>
              Delete group
            </button>
          ) : (
            <span />
          )}
          <span className="mb-set-wrap">
            <button type="button" className="mb-fbtn" disabled={busy} onClick={() => onDone({})}>
              Cancel
            </button>
            <button
              type="button"
              className="mb-fbtn mb-fbtn-pri"
              disabled={busy}
              onClick={() => void save()}
            >
              Save
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

function BlockingSettings({ backend }: { backend: BlockingBackend }) {
  const [onMac, setOnMac] = useState(() => readBlockerPrefs().enabled)
  // The last list read shows at once; the read replaces it.
  const [groups, setGroups] = useState<BlockGroup[]>(() => backend.cachedGroups())
  const [state, setState] = useState<BlockerState | null>(null)
  const [checking, setChecking] = useState(false)
  /** The group being edited, `'new'` for the add form, or null. */
  const [editing, setEditing] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    backend
      .listGroups()
      .then((g) => {
        if (live) setGroups(g)
      })
      .catch((e: unknown) => console.error('menubar: block groups not read', e))
    backend
      .state()
      .then((s) => {
        if (live && s) setState(s)
      })
      .catch((e: unknown) => console.error('menubar: blocker state not read', e))
    const off = backend.watch((s) => {
      if (live) setState(s)
    })
    return () => {
      live = false
      off()
    }
  }, [backend])

  function setMac(enabled: boolean) {
    saveBlockerPrefs({ enabled })
    setOnMac(enabled)
    void backend.sync()
  }

  async function setGroup(id: string, enabled: boolean) {
    try {
      const next = await backend.setGroupEnabled(id, enabled)
      setGroups((prev) => prev.map((g) => (g.id === id ? next : g)))
    } catch (e) {
      console.error('menubar: block group not changed', e)
    }
  }

  function done({ saved, deleted }: { saved?: BlockGroup; deleted?: string }) {
    setEditing(null)
    if (saved) {
      setGroups((prev) =>
        prev.some((g) => g.id === saved.id)
          ? prev.map((g) => (g.id === saved.id ? saved : g))
          : [...prev, saved],
      )
    }
    if (deleted) setGroups((prev) => prev.filter((g) => g.id !== deleted))
  }

  async function check() {
    setChecking(true)
    try {
      const s = await backend.check()
      if (s) setState(s)
    } catch (e) {
      console.error('menubar: blocker_check failed', e)
    } finally {
      setChecking(false)
    }
  }

  const browsers = (state?.browsers ?? []).filter((b) => b.status !== 'not_installed')
  // Today's count, live through the `blocker` event. Only for a group with
  // an allowance (the shell lists every such group it holds).
  const usageOf = (g: BlockGroup) =>
    g.dailyLimitOn ? (state?.usage ?? []).find((u) => u.id === g.id) : undefined

  return (
    <Section label="Blocking">
      <Switch label="Block sites on this Mac" on={onMac} onChange={setMac} />
      {groups.map((g) =>
        editing === g.id ? (
          <BlockGroupForm key={g.id} group={g} backend={backend} onDone={done} />
        ) : (
          <div key={g.id} data-group={g.id}>
            <Switch label={g.name} on={g.enabled} onChange={(on) => void setGroup(g.id, on)} />
            <div className="mb-bg-row">
              <span className="mb-set-note">
                {siteCount(g.domains.length)} · {ruleSummary(g)}
              </span>
              <button
                type="button"
                className="mb-mini"
                aria-label={`Edit ${g.name}`}
                disabled={editing !== null}
                onClick={() => setEditing(g.id)}
              >
                Edit
              </button>
            </div>
            {usageOf(g) ? (
              <span className="mb-set-note" data-usage={g.id}>
                {usageLine(usageOf(g)!)}
              </span>
            ) : null}
          </div>
        ),
      )}
      {editing === 'new' ? (
        <BlockGroupForm group={null} backend={backend} onDone={done} />
      ) : (
        <div className="mb-set">
          <button
            type="button"
            className="mb-fbtn"
            disabled={editing !== null}
            onClick={() => setEditing('new')}
          >
            Add group
          </button>
        </div>
      )}
      {browsers.map((b) => (
        <div className="mb-set" key={b.name} data-browser={b.name}>
          <span>{b.name}</span>
          <span className="mb-set-wrap">{BROWSER_STATUS[b.status]}</span>
          {b.status === 'denied' ? (
            <button type="button" className="mb-fbtn" onClick={backend.openAutomation}>
              Open Automation settings
            </button>
          ) : null}
        </div>
      ))}
      <div className="mb-set">
        <button
          type="button"
          className="mb-fbtn"
          disabled={checking}
          onClick={() => void check()}
        >
          Check browsers
        </button>
      </div>
      <p className="mb-hint">
        Quitting this app lifts every block.
      </p>
    </Section>
  )
}

/* ---- Hotkeys (D8–D10) ---- */

const HOTKEY_ROWS: HotkeyAction[] = ['scratchpad', 'focus', 'meditate']

function HotkeySettings({ hotkeys, grabRef }: { hotkeys: Hotkeys; grabRef: KeyGrab }) {
  const hk = useSyncExternalStore(hotkeys.subscribe, hotkeys.getState)
  const [recording, setRecording] = useState<HotkeyAction | null>(null)
  const [taken, setTaken] = useState<Partial<Record<HotkeyAction, string>>>({})
  const rec = useRef<HotkeyAction | null>(null)
  // Stop, start and rebind run one after another, never interleaved.
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const buttons = useRef<Partial<Record<HotkeyAction, HTMLButtonElement | null>>>({})

  const queue = (f: () => Promise<unknown>) => {
    chain.current = chain.current.then(f).catch((e: unknown) => {
      console.error('menubar: hotkey settings failed', e)
    })
  }

  // The recorder's state and handlers live in refs, so the key handler lent
  // to the view and the unmount cleanup always see the latest.
  const api = useRef({
    /** Release every global shortcut so the combo reaches the web view (D9). */
    begin(action: HotkeyAction) {
      rec.current = action
      setRecording(action)
      setTaken({})
      queue(() => hotkeys.stop())
    },
    /** Register again, whatever the outcome; then move the key if one came. */
    end(accel: string | null) {
      const action = rec.current
      if (!action) return
      rec.current = null
      setRecording(null)
      queue(async () => {
        await hotkeys.start()
        if (accel) await hotkeys.rebind(action, accel)
      })
    },
  })

  useEffect(() => {
    const { end } = api.current
    grabRef.current = (e: KeyboardEvent) => {
      const action = rec.current
      if (!action) return false
      // Every key goes to the recorder: none moves focus or clicks.
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        end(null)
        return true
      }
      const accel = accelFromEvent(e)
      if (!accel) return true
      const other = usedBy(hotkeys.getState().bound, action, accel)
      if (other) {
        setTaken({ [action]: `Already used for ${ACTION_LABEL[other]}` })
        end(null)
        return true
      }
      end(accel)
      return true
    }
    return () => {
      grabRef.current = null
      // Closed while recording (Done, Esc, the popover hiding): keys back.
      end(null)
    }
  }, [grabRef, hotkeys])

  return (
    <Section label="Hotkeys">
      {HOTKEY_ROWS.map((action) => {
        const on = recording === action
        const note = taken[action] ?? hk.failed[action]
        return (
          <div className="mb-set" key={action}>
            <span>{ACTION_LABEL[action]}</span>
            <button
              type="button"
              ref={(el) => {
                buttons.current[action] = el
              }}
              className={on ? 'mb-key mb-rec' : 'mb-key'}
              aria-label={`${ACTION_LABEL[action]}: ${
                on ? 'press keys' : hotkeyLabel(hk.bound[action])
              }`}
              onClick={() => {
                if (rec.current === action) return
                if (rec.current) api.current.end(null)
                api.current.begin(action)
                // WebKit does not focus a clicked button; blur must reach it.
                buttons.current[action]?.focus()
              }}
              onBlur={() => {
                if (rec.current === action) api.current.end(null)
              }}
              onKeyUp={(e) => {
                // The Space that finished a recording must not click again.
                if (e.code === 'Space') e.preventDefault()
              }}
            >
              {on ? 'Press keys…' : hotkeyLabel(hk.bound[action])}
            </button>
            {note ? <span className="mb-set-err">{note}</span> : null}
          </div>
        )
      })}
      <div className="mb-set">
        <span />
        <button
          type="button"
          className="mb-mini"
          onClick={() => {
            if (rec.current) api.current.end(null)
            setTaken({})
            queue(() => hotkeys.resetDefaults())
          }}
        >
          Reset to defaults
        </button>
      </div>
    </Section>
  )
}

/* ---- General (D11, D12) ---- */

const THEMES: ThemeChoice[] = ['auto', 'light', 'dark']

function GeneralSettings({
  theme,
  onTheme,
  backend,
}: {
  theme: ThemeChoice
  onTheme: (choice: ThemeChoice) => void
  backend: SettingsBackend
}) {
  const [login, setLogin] = useState<LoginItemState | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    backend
      .loginState()
      .then((s) => {
        if (live) setLogin(s)
      })
      .catch((e: unknown) => {
        console.error('menubar: login item state not read', e)
        if (live) setLogin(null)
      })
    return () => {
      live = false
    }
  }, [backend])

  async function setOn(on: boolean) {
    setBusy(true)
    try {
      setLogin(await backend.loginSet(on))
    } catch (e) {
      console.error('menubar: login item not changed', e)
      setLogin(await backend.loginState().catch(() => null))
    } finally {
      setBusy(false)
    }
  }

  // Not read yet: the switch waits. No shell (a browser) reads as a dev run.
  const status = login === undefined ? null : (login?.status ?? 'unavailable')

  return (
    <Section label="General">
      <div className="mb-set">
        <span>Theme</span>
        <Seg
          label="Theme"
          options={THEMES.map((t) => ({ value: t, text: THEME_LABEL[t] }))}
          value={theme}
          onChange={onTheme}
        />
      </div>
      <Switch
        label="Open at login"
        on={status === 'on'}
        disabled={status === null || status === 'unavailable' || busy}
        onChange={(on) => void setOn(on)}
      />
      {status === 'unavailable' ? (
        <span className="mb-set-note">Only in the installed app</span>
      ) : null}
      {status === 'other' ? (
        <span className="mb-set-note">
          Set for another copy{login?.path ? `: ${login.path}` : ''}
        </span>
      ) : null}
      <p className="mb-hint">
        Takes effect at your next login. macOS may list it under Login Items ›
        Allow in the Background.
      </p>
    </Section>
  )
}
