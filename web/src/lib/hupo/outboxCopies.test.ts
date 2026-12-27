// Hupomnemata fork only (not upstream). A copy goes no earlier than the
// original whose file it shares (file_id), or the server refuses it.
import { describe, expect, it } from 'vitest'
import type { OutboxOp } from '../db'
import { BATCH, planBatches } from '../outboxBatches'

let local = 0
const op = (entity: string, entityId: string, field: string, value: unknown): OutboxOp =>
  ({ id: `${entityId}-${field}-${local}`, local: local++, entity, entityId, field, value, ts: 1, device: 'd' }) as OutboxOp

describe('a copy and its original', () => {
  it('puts the original in an earlier request when the copy would open the gap', () => {
    const filler = Array.from({ length: BATCH - 1 }, (_, i) => op('task', `t${i}`, 'title', 'x'))
    const copy = ['task_id', 'name', 'size'].map((f) => op('attachment', 'a-copy', f, 'x'))
    copy.push(op('attachment', 'a-copy', 'file_id', 'z-orig'))
    const original = ['task_id', 'name', 'size'].map((f) => op('attachment', 'z-orig', f, 'x'))
    const batches = planBatches([...filler, ...copy, ...original])
    const at = (id: string) => batches.findIndex((b) => b.some((o) => o.entityId === id))
    expect(at('z-orig')).toBeLessThanOrEqual(at('a-copy'))
  })
})
