/*
 * Minutes as text (copied from the old dashboard's `src/lib/cat.ts` at
 * 427bcac, `fmtMin` only).
 */

/** Minutes → `1h 30m` / `45m` / `1h`. */
export function fmtMin(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h}h ${m}m` : `${h}h`
}
