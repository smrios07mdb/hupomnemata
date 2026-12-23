// A target habit's weeks or months that hold a skipped day (fork change
// hupo-habit-pause): unmet, they neither break its streak nor count. On its own so
// lib/habits.ts can read it without importing the pause itself.
export function pausedPeriods(records: ReadonlyMap<string, string>, periodOf: (date: string) => string): Set<string> {
  const out = new Set<string>()
  for (const [date, mark] of records) if (mark === 'skipped') out.add(periodOf(date))
  return out
}
