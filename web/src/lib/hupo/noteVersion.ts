// Fork (hupo-note-writes): the version check of a rewrite of a whole task note by the
// on-device assistant. Ported from internal/agenttools/hupo_note_version.go and pinned
// to it by plan.vectors.json.
import type { ProposedChange } from '../assistantTypes'
import { ArgError, present, ToolError, type Args } from '../assistantDevice/args'
import { str as field, type Row } from '../assistantDevice/data'
import { bodyVersion } from '../assistantDevice/readNotes'
import type { Clock } from '../types'

export interface Rewrite {
  task: Row
  version: string
}

/** The base_version beside a description, '' when nothing is replaced or the task was created in this turn. */
export function readRewrite(id: string, prefix: string, it: Args, overlay: ProposedChange[]): string {
  const sent = it.base_version
  if (sent !== undefined && sent !== null && typeof sent !== 'string') throw new ArgError(`${prefix}base_version: must be a string`)
  const version = (sent ?? '').trim()
  if (!present(it, 'description')) {
    if (version) throw new ArgError(`${prefix}base_version: only with description`)
    return ''
  }
  if (overlay.some((c) => c.create && c.entityId === id)) return ''
  if (!version) throw new ToolError('invalid_input', `${prefix}description replaces the task's whole note and needs base_version, the body_version get_task or get_note (kind task) returned; to add text at the end use append_to_note`)
  return version
}

/** Refuses the call when one of the notes changed since the version it was read at. */
export function checkRewrites(list: Rewrite[]): void {
  for (const { task, version } of list) {
    const current = bodyVersion(task._clock as Clock | undefined, task.appends).version
    if (current === version) continue
    throw new ToolError('body_changed', 'the note\'s text changed since you read it (on a device or by another call); nothing was changed. Read it again with get_note (kind task) and retry with its body_version.',
      { current_version: current, id: field(task, 'id'), kind: 'task' })
  }
}
