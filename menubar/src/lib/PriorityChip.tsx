/*
 * The P1 / P2 / P3 chip (copied from the old dashboard's
 * `src/components/PriorityChip.tsx` at 427bcac: the read-only span only).
 * OpenTodo's priority 4 is "none" and gets no chip.
 */
export type PriorityValue = 1 | 2 | 3

const PRIORITY_STYLES: Record<PriorityValue, { background: string; color: string }> = {
  1: {
    background: 'var(--destructive-soft)',
    color: 'hsl(var(--destructive))',
  },
  2: {
    background: 'color-mix(in srgb, var(--warn) 16%, transparent)',
    color: 'color-mix(in srgb, var(--warn) 62%, var(--ink))',
  },
  3: {
    background: 'var(--bg-alt)',
    color: 'var(--ink-3)',
  },
}

const chipClass =
  'mono inline-flex shrink-0 items-center rounded-sm px-1.5 py-[2px] text-[11px] font-semibold leading-[14px] tracking-[0.1em]'

export default function PriorityChip({ priority }: { priority: PriorityValue }) {
  return (
    <span className={chipClass} style={PRIORITY_STYLES[priority]}>
      P{priority}
    </span>
  )
}
