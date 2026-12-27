// Hupomnemata only (OpenSpec change sync-keeps-every-change, D2).
//
// The server takes 60 new comments a minute from one account and refuses the
// rest with `rate_limited`. They wait among the held ops (limits.ts). While any
// waits, later new comments wait behind it, and so do changes to a waiting
// comment and its files: sent alone, the server would refuse them for good.
import { db, getMeta, setMeta, type OutboxOp } from '../db'
import type { Op } from '../types'

/** The server's refusal of a comment over the limit (internal/sync/comments.go). */
export const RATE_LIMITED = 'rate_limited'
/** The server's window is a minute from its first comment: a minute after a refusal it is over. */
export const COMMENT_WAIT_MS = 61_000

const keyOf = (o: Op) => `${o.entity}:${o.entityId}`
const isNewComment = (o: Op) => o.entity === 'comment' && o.field === 'author_id'

/** The comments that wait, and the files on them and copies of those files. */
function waitingKeys(ops: Op[]): Set<string> {
  const keys = new Set(ops.filter(isNewComment).map(keyOf))
  for (let size = -1; size !== keys.size;) {
    size = keys.size
    for (const o of ops) {
      if (o.entity !== 'attachment' || typeof o.value !== 'string') continue
      if ((o.field === 'comment_id' && keys.has(`comment:${o.value}`)) || (o.field === 'file_id' && keys.has(`attachment:${o.value}`))) keys.add(keyOf(o))
    }
  }
  return keys
}

/**
 * While a new comment is held, moves the queued ops that must wait with it from
 * the outbox behind it.
 */
export async function holdBehindComments(heldKey: string): Promise<void> {
  await db.transaction('rw', db.outbox, db.meta, async () => {
    const held = await getMeta<Op[]>(heldKey, [])
    if (!held.some(isNewComment)) return
    const outbox = await db.outbox.orderBy('local').toArray()
    const waiting = waitingKeys([...held, ...outbox])
    const later = outbox.filter((o) => waiting.has(keyOf(o)))
    if (later.length === 0) return
    await setMeta(heldKey, [...held, ...later.map(({ local: _local, ...op }) => op)])
    await db.outbox.bulkDelete(later.map((o) => o.local as number))
  })
}

/** The queued ops to send now, in order. One transaction: an op typed meanwhile is moved, or left for the next plan. */
export function outboxToSend(heldKey: string): Promise<OutboxOp[]> {
  return db.transaction('rw', db.outbox, db.meta, async () => {
    await holdBehindComments(heldKey)
    return db.outbox.orderBy('local').toArray()
  })
}

/** The held comments and files the server has never seen: deleted meanwhile, they still go whole. */
export function heldCreations(held: Op[]): Set<string> {
  return new Set(held.filter((o) => (o.entity === 'comment' || o.entity === 'attachment') && o.field === 'author_id').map(keyOf))
}
