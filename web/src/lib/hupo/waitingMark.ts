// Fork (hupo-rewrite-waiting-lines): what a body version carries beside the
// clock while lines wait to be merged. Port of waitingMark in
// internal/sync/hupo_body_version.go, pinned to it by read.vectors.json.

/** '' when nothing waits, else '+' and the FNV-1a hash of the waiting append ids. */
export function waitingMark(appends: unknown): string {
  const ids = Object.entries((appends ?? {}) as Record<string, unknown>).filter(([, text]) => typeof text === 'string' && text).map(([id]) => id).sort()
  if (!ids.length) return ''
  let hash = 0x811c9dc5
  for (const ch of ids.join(',')) hash = Math.imul(hash ^ ch.charCodeAt(0), 0x01000193)
  return `+${(hash >>> 0).toString(16).padStart(8, '0')}`
}
