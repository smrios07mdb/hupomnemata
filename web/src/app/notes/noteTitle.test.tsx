// @vitest-environment happy-dom
// The title field of an open note: what was typed is saved to the note it was typed in,
// also when the browser's Back opens another note before the timed save.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db, useDatabase } from '../../lib/db'
import { createNote } from '../../lib/noteOps'
import { resetDeviceId } from '../../lib/ops'
import { setCurrentUserId } from '../../lib/sharing'
import { minWidthPx, render, type, waitFor } from '../../ui/test-utils'
import { resetPanel } from '../panel'
import { focusTitleOnOpen, NotePage } from './NoteEditor'

const original = window.matchMedia

beforeEach(() => {
  window.matchMedia = ((q: string) => ({
    matches: minWidthPx(q) <= 1280, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia
  useDatabase('note-title')
  resetDeviceId()
  setCurrentUserId('u-me')
  localStorage.clear()
  resetPanel()
})
afterEach(() => {
  window.matchMedia = original
  document.body.innerHTML = ''
})

describe('a note\'s title', () => {
  it('typed just before another note opens is saved to its own note, and the other keeps its title', async () => {
    const first = await createNote({ title: 'Boiler' })
    const second = await createNote({ title: 'Holiday' })
    const field = (c: HTMLElement) => c.querySelector<HTMLTextAreaElement>('textarea[data-note-title-field]')
    const { container, rerender } = await render(<NotePage id={first} />)
    await waitFor(() => field(container)?.value === 'Boiler', 'the first note')
    field(container)!.focus()
    await type(field(container)!, 'Boiler manual')
    // Back, within the pause before the timed save: the field never loses focus first.
    await rerender(<NotePage id={second} />)
    await waitFor(() => !!container.querySelector(`[data-note-form="${second}"]`), 'the second note')
    await waitFor(async () => (await db.notes.get(first))!.title === 'Boiler manual', 'the typed title on its own note')
    expect((await db.notes.get(second))!.title).toBe('Holiday')
    expect(field(container)!.value).toBe('Holiday')
  })

  it('takes the focus a new note asked for, and no note opened after it does', async () => {
    window.matchMedia = ((q: string) => ({
      matches: minWidthPx(q) <= 390, media: q, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as typeof window.matchMedia
    const fresh = await createNote({ title: '' })
    const other = await createNote({ title: 'Holiday' })
    const title = (id: string) => document.querySelector<HTMLTextAreaElement>(`[data-note-form="${id}"] textarea[data-note-title-field]`)
    focusTitleOnOpen(fresh)
    const { rerender } = await render(<NotePage id={fresh} />)
    await waitFor(() => !!title(fresh) && document.activeElement === title(fresh), 'the new note\'s title focused')
    await rerender(<NotePage id={other} />)
    await waitFor(() => title(other)?.value === 'Holiday', 'the other note')
    expect(document.activeElement).not.toBe(title(other))
    // Back on the new note: its focus was taken once.
    await rerender(<NotePage id={fresh} />)
    await waitFor(() => !!title(fresh), 'the new note again')
    expect(document.activeElement).not.toBe(title(fresh))
  })
})
