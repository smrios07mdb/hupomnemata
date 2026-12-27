// Hupomnemata only (hupo-import-everything): the export's collections that the
// import and the readable copy left out, each with its entity kind, as the
// server reads them (internal/importer/hupo_ownkinds.go).
import type { Entity } from '../types'

export const HUPO_IMPORTED: Readonly<Record<string, Entity>> = {
  frames: 'frame', slots: 'slot', habit_tallies: 'habit_tally', goals: 'goal', goal_links: 'goal_link',
  goal_metric_entries: 'goal_metric_entry', resurface: 'resurface', forms: 'form',
}
