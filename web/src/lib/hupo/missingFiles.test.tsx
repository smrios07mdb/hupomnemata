// @vitest-environment happy-dom
// Hupomnemata fork only (not upstream). After a restore, an item whose file the
// server no longer has says so.
import 'fake-indexeddb/auto'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, setMeta, useDatabase } from '../db'
import { applyOps, createTask, resetDeviceId } from '../ops'
import type { Op } from '../types'
import { click, flush, render, waitFor } from '../../ui/test-utils'
import { AttachmentsRow, CommentAttachments } from '../../app/task-detail/AttachmentsRow'

let n = 0
let task = ''
beforeEach(async () => {
  useDatabase(`missing-files-${Date.now()}-${n++}`)
  resetDeviceId()
  await setMeta('userId', 'me')
  task = await createTask({ title: 'Report' })
  await db.outbox.clear()
})
const mounted: { unmount: () => Promise<void> }[] = []
afterEach(async () => {
  for (const r of mounted.splice(0)) await r.unmount()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** An uploaded file from another device. */
async function uploadedFile(id: string, name: string, mime = 'application/pdf') {
  let ts = 100
  const op = (field: string, value: unknown, device = 'other'): Op => ({ id: `${id}-${field}`, entity: 'attachment', entityId: id, field, value, ts: ts++, device })
  await applyOps([op('task_id', task), op('author_id', 'ana'), op('name', name), op('mime', mime), op('size', 2048), op('sha256', 'ab'), op('created_at', 5), op('uploaded_at', 9, 'server')])
}

const li = (id: string) => document.querySelector<HTMLElement>(`[data-attachment="${id}"]`)

describe('a file the server lost', () => {
  it('says so on its item and opens nothing', async () => {
    const fetched = vi.fn(async (url: string, _init?: RequestInit) => new Response(null, { status: url.includes('a-gone') ? 404 : 200 }))
    vi.stubGlobal('fetch', fetched)
    const open = vi.fn()
    vi.stubGlobal('open', open)
    await uploadedFile('a-gone', 'Lost.pdf')
    await uploadedFile('a-here', 'Kept.pdf')
    mounted.push(await render(<AttachmentsRow taskId={task} userId="me" role="owner" />))

    await waitFor(() => !!li('a-gone')?.textContent?.includes('Missing on the server'))
    expect(li('a-here')!.textContent).not.toContain('Missing on the server')
    expect(fetched.mock.calls.every(([, init]) => init?.method === 'HEAD')).toBe(true)

    await click(li('a-gone')!.querySelector<HTMLElement>('[data-attachment-open]')!)
    await waitFor(() => !!li('a-gone')!.textContent?.includes('This file is missing on the server.'))
    expect(open).not.toHaveBeenCalled()
  })

  it('says nothing while the server does not answer', async () => {
    const fetched = vi.fn(async () => { throw new TypeError('offline') })
    vi.stubGlobal('fetch', fetched)
    await uploadedFile('a-gone', 'Lost.pdf')
    mounted.push(await render(<AttachmentsRow taskId={task} userId="me" role="owner" />))
    await waitFor(() => fetched.mock.calls.length > 0)
    expect(li('a-gone')!.textContent).not.toContain('Missing on the server')
  })
})

/** An entry from another device whose file was never stored, or whose mark this device never got. */
async function unsentFile(id: string, name: string, createdAt: number, comment: string | null = null) {
  let ts = 100
  const op = (field: string, value: unknown): Op => ({ id: `${id}-${field}`, entity: 'attachment', entityId: id, field, value, ts: ts++, device: 'other' })
  await applyOps([op('task_id', task), op('comment_id', comment), op('author_id', 'ana'), op('name', name), op('mime', 'application/pdf'), op('size', 2048), op('sha256', 'ab'), op('created_at', createdAt)])
}

const answering = (status: () => number) => {
  const fetched = vi.fn(async () => new Response(null, { status: status() }))
  vi.stubGlobal('fetch', fetched)
  return fetched
}

async function row() {
  mounted.push(await render(<AttachmentsRow taskId={task} userId="me" role="owner" />))
}

const says = (id: string, words: string) => !!li(id)?.textContent?.includes(words)

describe('asking again', () => {
  it('opens the item again once the server marks the file anew', async () => {
    let status = 404
    answering(() => status)
    await uploadedFile('a1', 'Scan.pdf')
    await row()
    await waitFor(() => says('a1', 'Missing on the server'))
    status = 200
    await applyOps([{ id: 'claimed', entity: 'attachment', entityId: 'a1', field: 'uploaded_at', value: 20, ts: 500, device: 'server' }])
    await waitFor(() => !says('a1', 'Missing on the server'))
  })

  it('asks once, again after a restore, and keeps the answer while there is none', async () => {
    let status = 404
    const fetched = answering(() => status)
    await uploadedFile('a1', 'Scan.pdf')
    await row()
    await waitFor(() => says('a1', 'Missing on the server'))
    // A change of this device's own goes out and comes back: nothing to ask.
    const local = await db.outbox.add({ id: 'edit', entity: 'task', entityId: task, field: 'title', value: 'x', ts: 1, device: 'd' })
    await flush()
    await db.outbox.delete(local)
    await flush()
    expect(fetched).toHaveBeenCalledTimes(1)
    status = 503
    await setMeta('generation', 'restored')
    await waitFor(() => fetched.mock.calls.length === 2)
    await flush()
    expect(says('a1', 'Missing on the server')).toBe(true)
  })
})

describe('an image whose thumbnail failed', () => {
  const thumb = () => li('a1')?.querySelector('img') ?? null
  const fail = (img: HTMLImageElement) => act(async () => { img.dispatchEvent(new Event('error')) })
  const markedAnew = () => applyOps([{ id: 'claimed', entity: 'attachment', entityId: 'a1', field: 'uploaded_at', value: 20, ts: 500, device: 'server' }])

  it('loads it again once the server marks the file anew', async () => {
    let status = 404
    answering(() => status)
    await uploadedFile('a1', 'Photo.png', 'image/png')
    await row()
    await waitFor(() => !!thumb())
    // The thumbnail fails before the server has answered the check.
    await fail(thumb()!)
    await waitFor(() => says('a1', 'Missing on the server'))
    expect(thumb()).toBeNull()
    status = 200
    await markedAnew()
    await waitFor(() => !says('a1', 'Missing on the server') && !!thumb())
    expect(thumb()!.getAttribute('src')).toBe('/api/v1/attachments/a1/content')
  })

  it('does not count a late failure of the request made before the new mark', async () => {
    answering(() => 200)
    await uploadedFile('a1', 'Photo.png', 'image/png')
    await row()
    await waitFor(() => !!thumb())
    const before = thumb()!
    await markedAnew()
    await waitFor(() => thumb() !== before)
    await fail(before)
    expect(says('a1', 'Missing on the server')).toBe(false)
    expect(thumb()).not.toBeNull()
  })
})

describe('a file no device has sent', () => {
  it('says after a day that it is not on the server, and before that that it is uploading', async () => {
    answering(() => 404)
    await unsentFile('old', 'Old.pdf', Date.now() - 2 * 86_400_000)
    await unsentFile('new', 'New.pdf', Date.now())
    await row()
    await waitFor(() => says('old', 'Not on the server'))
    expect(says('new', 'Uploading on another device')).toBe(true)
    await click(li('old')!.querySelector<HTMLElement>('[data-attachment-open]')!)
    await waitFor(() => says('old', 'You may need to add it again.'))
  })
})

describe('a file on a comment', () => {
  const chips = async () => {
    const list = await db.attachments.toArray()
    const view = await render(<CommentAttachments list={list} />)
    mounted.push(view)
    return view.container
  }

  it('says it is missing on the server and opens nothing', async () => {
    answering(() => 404)
    const open = vi.fn()
    vi.stubGlobal('open', open)
    await uploadedFile('a1', 'Scan.pdf')
    await db.attachments.update('a1', { comment_id: 'c1' })
    const chip = await chips()
    await waitFor(() => !!chip.textContent?.includes('Missing on the server'))
    await click(chip.querySelector('button')!)
    await waitFor(() => !!chip.textContent?.includes('This file is missing on the server.'))
    expect(open).not.toHaveBeenCalled()
  })

  it('says an old unsent one is not on the server', async () => {
    await unsentFile('old', 'Old.pdf', 5, 'c1')
    const chip = await chips()
    expect(chip.textContent).toContain('Not on the server')
    await click(chip.querySelector('button')!)
    await waitFor(() => !!chip.textContent?.includes('You may need to add it again.'))
  })
})
