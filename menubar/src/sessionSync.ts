/*
 * Sessions on the server for one signed-in account (Hupomnemata P7): the
 * live focus (`ot/live.ts`) and the ledger drain (`ot/drain.ts`) over the
 * two host tasks (`ot/hosts.ts`). Building it starts nothing; `start` does,
 * and its cleanup stops it (restartable, for StrictMode).
 *
 * The drain runs at start (launch or sign-in), on the shell's `sessions`
 * event, when the popover is shown and every 5 minutes. The live focus
 * follows the pomodoro only once `/me` has confirmed the account owns the
 * ledger, so another account's focus or rows are never written.
 */
import type { Client } from './ot/client'
import { createDrain, type Ledger } from './ot/drain'
import { createHosts } from './ot/hosts'
import { createLive, type LiveSnapshot } from './ot/live'
import { readAccountPrefs } from './ot/prefs'
import { logicalDay } from './ot/today'

export const DRAIN_EVERY_MS = 5 * 60 * 1000
/** Sign-out and Quit wait this long for the last writes. */
export const SETTLE_MS = 5000

export type SessionSync = ReturnType<typeof createSessionSync>

export function createSessionSync(deps: {
  client: Pick<Client, 'get' | 'create' | 'patch' | 'post'>
  pomodoro: {
    subscribe: (listener: () => void) => () => void
    getState: () => { snapshot: LiveSnapshot }
    refresh: () => Promise<void>
  }
  ledger: Ledger
  watchSessions: (onAdded: () => void) => () => void
  watchPopover: (onChange: (shown: boolean) => void) => () => void
  notify: (message: string) => void
  now?: () => number
  everyMs?: number
}) {
  const { client, pomodoro } = deps
  const now = deps.now ?? (() => Date.now())
  const hosts = createHosts({ client, today: () => logicalDay(now(), readAccountPrefs().dayStart), now })
  const live = createLive({ client, hosts, notify: deps.notify, now })
  const drain = createDrain({ client, ledger: deps.ledger, live, hosts })
  let unsubscribe: (() => void) | null = null
  let started = false

  function attach() {
    if (!started || unsubscribe) return
    unsubscribe = pomodoro.subscribe(() => void live.observe(pomodoro.getState().snapshot))
    // The shell's state now: a focus to show, or one a killed run left open.
    void pomodoro.refresh()
  }

  function kick() {
    drain.ensureOwner().then(attach, () => {})
    void drain.drain()
  }

  return {
    live,
    drain: drain.drain,
    start() {
      started = true
      kick()
      const offSessions = deps.watchSessions(kick)
      const offShown = deps.watchPopover((shown) => {
        if (shown) kick()
      })
      const timer = setInterval(kick, deps.everyMs ?? DRAIN_EVERY_MS)
      return () => {
        started = false
        offSessions()
        offShown()
        clearInterval(timer)
        unsubscribe?.()
        unsubscribe = null
      }
    },
    /** The live focus's last steps, then one drain; at most `ms`. */
    settle(ms: number = SETTLE_MS): Promise<void> {
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        void live
          .idle()
          .then(() => drain.drain())
          .finally(() => {
            clearTimeout(timer)
            resolve()
          })
      })
    },
  }
}
