/*
 * Block groups as the menu bar reads them (copied from the old dashboard's
 * `src/db/types.ts` and `src/lib/blockRules.ts` at 427bcac: the type and
 * the rule summary only). Since P8 they come from the server's
 * `/api/v1/block-groups` through `src/ot/blockGroups.ts`, which maps the
 * server's ISO weekdays to the JS days kept here (0 = Sunday).
 */

export type BlockGroup = {
  id: string
  userId: string
  name: string
  domains: string[]
  enabled: boolean
  blockInFocus: boolean
  blockOnSchedule: boolean
  scheduleDays: number[]
  scheduleFrom: string
  scheduleTo: string
  /** A daily allowance, shared by the group's sites. */
  dailyLimitOn: boolean
  /** Minutes a day, 1–1440; read only while `dailyLimitOn`. */
  dailyLimitMinutes: number
  sortOrder: number
  createdAt: string
  updatedAt: string
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** Monday first, the order the summary reads days in. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

/** `HH:MM` → `9:00 AM`. Fixed format, not the locale's. */
export function clockLabel(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number)
  const suffix = h < 12 ? 'AM' : 'PM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}

/** `[1,2,3,4,5]` → `Mon–Fri`; every day → `Every day`; else a list. */
export function daysLabel(days: number[]): string {
  const set = new Set(days)
  const ordered = WEEK_ORDER.filter((d) => set.has(d))
  if (ordered.length === 7) return 'Every day'
  if (ordered.length === 0) return 'No days'
  const first = WEEK_ORDER.indexOf(ordered[0]!)
  const contiguous = ordered.every((d, i) => WEEK_ORDER[first + i] === d)
  if (contiguous && ordered.length >= 3) {
    return `${SHORT_DAYS[ordered[0]!]}–${SHORT_DAYS[ordered[ordered.length - 1]!]}`
  }
  return ordered.map((d) => SHORT_DAYS[d]).join(', ')
}

/**
 * `Focus`, `Mon–Fri 9:00 AM – 5:00 PM`, `30 min a day` (chunk 100), the ones
 * that are on joined by ` · `, or `No trigger` when all three are off.
 */
export function ruleSummary(
  group: Pick<
    BlockGroup,
    | 'blockInFocus'
    | 'blockOnSchedule'
    | 'scheduleDays'
    | 'scheduleFrom'
    | 'scheduleTo'
    | 'dailyLimitOn'
    | 'dailyLimitMinutes'
  >,
): string {
  const parts: string[] = []
  if (group.blockInFocus) parts.push('Focus')
  if (group.blockOnSchedule) {
    parts.push(
      `${daysLabel(group.scheduleDays)} ${clockLabel(group.scheduleFrom)} – ${clockLabel(group.scheduleTo)}`,
    )
  }
  if (group.dailyLimitOn) parts.push(`${group.dailyLimitMinutes} min a day`)
  return parts.length ? parts.join(' · ') : 'No trigger'
}
