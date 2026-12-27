// Fork: waits for a condition by the real clock, also while a test fakes the timers. The
// first exchange loads code on demand, and on a busy machine that takes longer than any
// fixed number of event loop turns.
const { setImmediate: nextTask } = globalThis as unknown as { setImmediate: (fn: () => void) => void }
// Taken before a test fakes them.
const now = performance.now.bind(performance)

export async function until(cond: () => boolean, what: string, limitMs = 10_000): Promise<void> {
  const end = now() + limitMs
  while (!cond()) {
    if (now() >= end) throw new Error(`timed out waiting for ${what}`)
    await new Promise<void>((r) => nextTask(r))
  }
}
