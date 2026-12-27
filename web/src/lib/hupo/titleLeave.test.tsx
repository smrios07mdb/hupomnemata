// @vitest-environment happy-dom
// A title still being typed is saved when the field is not left first (OpenSpec change
// save-title-on-leave): on the task panel, the task page and the phone page.
import 'fake-indexeddb/auto'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closePanel, openTaskPanel, resetPanel, setTaskDialogChosen, setTaskSplit } from '../../app/panel'
import { PanelHost } from '../../app/PanelHost'
import { navigate } from '../../app/router'
import { Shell } from '../../app/Shell'
import { hasScope } from '../../app/shortcuts/dispatch'
import { setVimEnabled } from '../../app/vim/prefs'
import { resetTaskTrail } from '../../app/taskTrail'
import { flush, key, minWidthPx, render, type, waitFor } from '../../ui/test-utils'
import { db } from '../db'
import { createTask, mutate, resetDeviceId } from '../ops'
import type { User } from '../types'
import { UNSAVED_TITLES_KEY } from './titleJournal'

const user = { id: 'u1', email: 'a@example.com', name: 'Ada', role: 'owner', created_at: 0 } as unknown as User

type Surface = 'panel' | 'page' | 'phone'

function screen(surface: Surface) {
  const width = surface === 'phone' ? 390 : 1440
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: (surface === 'phone' && q.includes('pointer: coarse')) || (q.includes('min-width') && minWidthPx(q) <= width),
    media: q, onchange: null, addEventListener() {}, removeEventListener() {},
  }))
}

beforeEach(async () => {
  localStorage.clear()
  await db.delete()
  await db.open()
  resetDeviceId()
  resetPanel()
  resetTaskTrail()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
})

afterEach(() => {
  resetPanel()
  resetTaskTrail()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// Not the copy of a closed panel that slides out.
const field = () => [...document.querySelectorAll<HTMLTextAreaElement>('[data-task-title]')].find((el) => !el.closest('.panel-exit')) ?? null
/** Waits for a write under way (noted until done), then long enough for another: these tests assert there is none. */
const settle = async () => {
  await waitFor(() => localStorage.getItem(UNSAVED_TITLES_KEY) === null, 'the title write')
  // eslint-disable-next-line test-hygiene/no-fixed-wait -- asserts that nothing more is saved
  await flush(40)
}
/** The titles written for a task, oldest first. */
const written = async (id: string) => (await db.outbox.toArray()).filter((o) => o.entityId === id && o.field === 'title').map((o) => o.value)
const writtenSince = async (id: string, before: number) => (await written(id)).slice(before)

async function setup(surface: Surface) {
  screen(surface)
  const id = await createTask({ title: 'Order the tiles' })
  const other = await createTask({ title: 'Paint the fence' })
  navigate(surface === 'panel' ? { view: 'inbox' } : { view: 'task', id })
  // The panel: its host beside a split page. The page and the phone: the whole shell, routes and all.
  if (surface === 'panel') setTaskSplit(true)
  const app = await render(surface === 'panel' ? <PanelHost user={user} /> : <Shell user={user} onLogout={() => {}} />)
  const shows = (title: string) => waitFor(() => field()?.value === title, `the title field showing ${title}`)
  if (surface === 'panel') await act(async () => openTaskPanel(id))
  await shows('Order the tiles')
  // Each surface is the one it says.
  expect(field()!.closest('[data-detail-for]')!.getAttribute('data-detail-variant')).toBe(surface)
  const before = (await written(id)).length
  const otherBefore = (await written(other)).length
  return {
    id, other, app, shows,
    edit: async (text: string) => {
      await act(async () => { field()!.focus() })
      await type(field()!, text)
    },
    back: async () => {
      await act(async () => { if (surface === 'panel') closePanel(); else navigate({ view: 'inbox' }) })
      await waitFor(() => !field(), 'the task to close')
      await settle()
    },
    openOther: async () => {
      await act(async () => { if (surface === 'panel') openTaskPanel(other); else navigate({ view: 'task', id: other }) })
      await shows('Paint the fence')
      await settle()
    },
    titles: () => writtenSince(id, before),
    otherTitles: () => writtenSince(other, otherBefore),
  }
}

const hidden = async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  await settle()
}
const closing = (event: 'pagehide' | 'beforeunload') => async () => {
  await act(async () => { window.dispatchEvent(new Event(event)) })
  await settle()
}
const leavePage = [['the page hides', hidden], ['the page closes (pagehide)', closing('pagehide')], ['the page unloads (beforeunload)', closing('beforeunload')]] as const

describe.each(['panel', 'page', 'phone'] as const)('a typed title on the %s', (surface) => {
  it.each(leavePage)('is saved once when %s', async (_name, leave) => {
    const s = await setup(surface)
    await s.edit('Order the grey tiles')
    await leave()
    expect(await s.titles()).toEqual(['Order the grey tiles'])
    // The rest of the close, and leaving the field afterwards, save nothing again.
    await hidden()
    await closing('pagehide')()
    await act(async () => { field()!.blur() })
    await settle()
    expect(await s.titles()).toEqual(['Order the grey tiles'])
    await s.app.unmount()
  })

  it('is saved once when he goes Back', async () => {
    const s = await setup(surface)
    await s.edit('Order the grey tiles')
    await s.back()
    expect(await s.titles()).toEqual(['Order the grey tiles'])
    await s.app.unmount()
  })

  it('is saved to its own task when another opens in the same place', async () => {
    const s = await setup(surface)
    await s.edit('Order the grey tiles')
    await s.openOther()
    expect(await s.titles()).toEqual(['Order the grey tiles'])
    expect(await s.otherTitles()).toEqual([])
    await s.app.unmount()
  })

  it('applies what was typed once when the page hides, and shows the saved title', async () => {
    const s = await setup(surface)
    await s.edit('Order the tiles p1')
    await hidden()
    await waitFor(async () => (await db.tasks.get(s.id))?.priority === 1, 'the priority')
    await s.shows('Order the tiles')
    await act(async () => { field()!.blur() })
    await settle()
    expect((await db.outbox.toArray()).filter((o) => o.entityId === s.id && o.field === 'priority' && o.value === 1)).toHaveLength(1)
    await s.app.unmount()
  })

  it('goes on after the page hid: what is typed next is saved too', async () => {
    const s = await setup(surface)
    await s.edit('Order the grey tiles')
    await hidden()
    await s.edit('Order the grey tiles today maybe')
    await s.back()
    expect((await s.titles())[0]).toBe('Order the grey tiles')
    expect((await db.tasks.get(s.id))?.title).toContain('maybe')
    await s.app.unmount()
  })

  it('is dropped by Escape, then neither hiding nor Back saves it', async () => {
    const s = await setup(surface)
    await s.edit('Order the grey tiles')
    await key(field()!, 'Escape')
    expect(field()!.value).toBe('Order the tiles')
    await hidden()
    await s.back()
    expect(await s.titles()).toEqual([])
    await s.app.unmount()
  })

  it('is not saved when nothing changed', async () => {
    const s = await setup(surface)
    await act(async () => { field()!.focus() })
    await hidden()
    await closing('pagehide')()
    await s.edit('Order the tiles!')
    await s.edit('Order the tiles')
    await s.back()
    expect(await s.titles()).toEqual([])
    await s.app.unmount()
  })

  it('left empty keeps the old title, and the field stays empty while the page is hidden', async () => {
    const s = await setup(surface)
    await s.edit('')
    await hidden()
    expect(field()!.value).toBe('')
    await s.back()
    expect(await s.titles()).toEqual([])
    await s.app.unmount()
  })
})

describe('a typed title in the task dialog', () => {
  it('is dropped by Escape, which still closes the dialog', async () => {
    screen('panel')
    setTaskDialogChosen(true)
    const id = await createTask({ title: 'Order the tiles' })
    navigate({ view: 'today' })
    const app = await render(<Shell user={user} onLogout={() => {}} />)
    await act(async () => { setTaskDialogChosen(true); openTaskPanel(id) })
    await waitFor(() => field()?.value === 'Order the tiles' && !!field()!.closest('[data-detail-variant="dialog"]'), 'the dialog')
    const before = (await written(id)).length
    await act(async () => { field()!.focus() })
    await type(field()!, 'Order the grey tiles')
    await key(field()!, 'Escape')
    await waitFor(() => !field(), 'the dialog to close')
    await settle()
    expect(await writtenSince(id, before)).toEqual([])
    await app.unmount()
  })
})

// A real page that closes never finishes the write: the note made on this device is what is left.
describe('a title noted on this device', () => {
  const noted = () => localStorage.getItem(UNSAVED_TITLES_KEY)

  /** What the close leaves behind: the note, with the write never done. */
  async function cutOff(): Promise<{ id: string; note: string }> {
    const s = await setup('page')
    await s.edit('Order the grey tiles')
    let note = ''
    const before = (await db.tasks.get(s.id))!
    // Read in the same turn as the close, before any database read can have run.
    await act(async () => { window.dispatchEvent(new Event('pagehide')); note = noted() ?? '' })
    await waitFor(() => noted() === null, 'the write to finish')
    await s.app.unmount()
    // The whole row as it was, field times and all: the write never happened.
    await db.tasks.put(before)
    return { id: s.id, note }
  }

  async function start(note: string) {
    // Offline: no first sync to wait for (titleReplay.test.tsx covers the wait).
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    localStorage.setItem(UNSAVED_TITLES_KEY, note)
    navigate({ view: 'inbox' })
    const app = await render(<Shell user={user} onLogout={() => {}} />)
    await waitFor(() => noted() === null, 'the note to be dealt with')
    await settle()
    return app
  }

  it('is written as the page closes, at once, and saved at the next start', async () => {
    const { id, note } = await cutOff()
    expect(note).toContain('Order the grey tiles')
    const app = await start(note)
    expect((await db.tasks.get(id))?.title).toBe('Order the grey tiles')
    await app.unmount()
  })

  it('is dropped when the task was renamed since', async () => {
    const { id, note } = await cutOff()
    await mutate('task', id, { title: 'Order the slate' })
    const app = await start(note)
    expect((await db.tasks.get(id))?.title).toBe('Order the slate')
    await app.unmount()
  })
})

describe('with Vim keys', () => {
  afterEach(() => setVimEnabled(false))

  it('Escape leaves the title on the task page and keeps the text', async () => {
    setVimEnabled(true)
    const s = await setup('page')
    // The Vim layer loads after the first screen; its Escape is what leaves the field.
    await waitFor(() => hasScope('vim'), 'the Vim keys')
    await s.edit('Order the grey tiles')
    await key(field()!, 'Escape')
    await settle()
    expect(await s.titles()).toEqual(['Order the grey tiles'])
    await s.app.unmount()
  })
})
