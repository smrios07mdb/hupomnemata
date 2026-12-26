// Site block groups in an own export imported into an encrypted account
// (hupo-site-block-groups): the menu bar's groups are plain text by design, so
// they go up with the structure instead of being dropped.
import { describe, expect, it } from 'vitest'
import { splitOwnExport } from '../importContent'

const group = {
  id: 'g1', name: 'Evening sites', domains: ['x.com', 'video.example.com'], enabled: false, block_in_focus: true, block_on_schedule: true,
  schedule_days: '1,3,5', schedule_from: '22:00', schedule_to: '06:00', daily_limit_on: true, daily_limit_minutes: 45, position: 2,
  created_at: 1, updated_at: 2, deleted_at: null,
}
const file = (rows: unknown) => ({ format: 'opentodo-export', version: 1, 'block-groups': rows })

describe('block groups of an own export, encrypted account', () => {
  it('are uploaded with every field, deleted ones too', () => {
    const gone = { ...group, id: 'g2', deleted_at: 9 }
    const { structure, values, titles } = splitOwnExport(file([group, gone]))
    expect(structure['block-groups']).toEqual([group, gone])
    expect(values).toEqual([])
    expect(titles.g1).toBe('Evening sites')
  })

  it('leave anything that is no field of a group on the device', () => {
    const { structure } = splitOwnExport(file([{ ...group, note: 'private' }, 'text', null]))
    expect(structure['block-groups']).toEqual([group])
  })

  it('are absent when the file has none', () => {
    expect(splitOwnExport({ format: 'opentodo-export', version: 1 }).structure).not.toHaveProperty('block-groups')
    expect(splitOwnExport(file('text')).structure).not.toHaveProperty('block-groups')
  })
})
