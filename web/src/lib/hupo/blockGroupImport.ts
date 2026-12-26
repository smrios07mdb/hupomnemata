// Site block groups of an own export, for an import into an encrypted account
// (hupo-site-block-groups). The entity is declared outside ops.go, so the web
// app's op schema does not know it. A group is plain text by design, its name
// and sites too (docs/site-blocking.md): the whole row goes up with the
// structure. An allow-list like splitOwnExport: anything else stays here.

/** The export key of block_group (internal/sync/hupo_blockgroup.go). */
export const BLOCK_GROUPS = 'block-groups'

const FIELDS = [
  'id', 'name', 'domains', 'enabled', 'block_in_focus', 'block_on_schedule', 'daily_limit_on', 'schedule_days', 'schedule_from',
  'schedule_to', 'daily_limit_minutes', 'position', 'created_at', 'updated_at', 'deleted_at',
] as const

/** The groups of an export as they are uploaded; their names, by id, go into `titles` for the preview. Null when the file has none. */
export function blockGroupRows(list: unknown, titles: Record<string, string>): Record<string, unknown>[] | null {
  if (!Array.isArray(list)) return null
  return list.filter((g): g is Record<string, unknown> => !!g && typeof g === 'object' && !Array.isArray(g)).map((g) => {
    if (typeof g.id === 'string' && typeof g.name === 'string') titles[g.id] = g.name
    return Object.fromEntries(FIELDS.filter((f) => f in g).map((f) => [f, g[f]]))
  })
}
