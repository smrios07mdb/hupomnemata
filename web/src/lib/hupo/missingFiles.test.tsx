// @vitest-environment happy-dom
// Hupomnemata fork only (not upstream). After a restore, an item whose file the
// server no longer has says so.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, setMeta, useDatabase } from '../db'
import { applyOps, createTask, resetDeviceId } from '../ops'
import type { Op } from '../types'
import { click, render, waitFor } from '../../ui/test-utils'
import { AttachmentsRow } from '../../app/task-detail/AttachmentsRow'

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
async function uploadedFile(id: string, name: string) {
  let ts = 100
  const op = (field: string, value: unknown, device = 'other'): Op => ({ id: `${id}-${field}`, entity: 'attachment', entityId: id, field, value, ts: ts++, device })
  await applyOps([op('task_id', task), op('author_id', 'ana'), op('name', name), op('mime', 'application/pdf'), op('size', 2048), op('sha256', 'ab'), op('created_at', 5), op('uploaded_at', 9, 'server')])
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
