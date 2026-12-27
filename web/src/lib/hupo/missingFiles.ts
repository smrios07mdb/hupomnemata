// Hupomnemata fork only (not upstream).
//
// After a restore from a backup, a device can hold an entry marked uploaded
// whose file the server no longer has: the server claims the files it kept, and
// leaves the others unmarked. Ask the server, so the item says so before it is
// opened.
import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { contentUrl, type AttachmentState } from '../attachments'
import { db, getMeta } from '../db'
import { fetchWithTimeout } from '../http'
import type { Attachment } from '../types'

const NONE: ReadonlySet<string> = new Set()
const DAY_MS = 86_400_000

/**
 * A file no device has sent for a day. The server cannot tell a lost file from
 * one not sent yet, so the item says what is true of both: it is not there.
 */
export function neverArrived(a: Attachment, state: AttachmentState): boolean {
  return state === 'pending' && Date.now() - a.created_at > DAY_MS
}

/**
 * The ids in rows whose file the server says it does not have. A file is asked
 * about once, and again when the server marks it anew or after a restore.
 */
export function useFilesGone(rows: Attachment[], blobs: ReadonlyMap<string, unknown>): ReadonlySet<string> {
  // A file this device holds opens from here, so the server's copy does not matter.
  const files = rows.filter((a) => !a.url && a.uploaded_at && !blobs.has(a.id)).map((a) => `${a.id} ${a.uploaded_at}`).join(',')
  const any = files !== ''
  // Nothing to ask about reads nothing from the database.
  const log = useLiveQuery(async () => any ? {
    // While changes wait to be sent (as after a restore), the server may not know an entry yet.
    sent: (await db.outbox.count()) === 0,
    generation: await getMeta<string>('generation', ''),
  } : undefined, [any])
  const sent = log?.sent ?? false
  const generation = log?.generation ?? ''
  const answers = useRef(new Map<string, { asked: string; gone: boolean }>())
  const [gone, setGone] = useState(NONE)
  useEffect(() => {
    if (!sent || !files) return
    let live = true
    void Promise.all(files.split(',').map(async (file) => {
      const [id, mark] = file.split(' ')
      const asked = `${mark} ${generation}`
      if (answers.current.get(id)?.asked === asked) return
      // No answer (offline, or an error) says nothing about the file: the last answer stands.
      const res = await fetchWithTimeout(contentUrl(id), { method: 'HEAD', credentials: 'same-origin' }).catch(() => null)
      if (res?.ok || res?.status === 404) answers.current.set(id, { asked, gone: res.status === 404 })
    })).then(() => {
      if (live) setGone(new Set([...answers.current].filter(([, answer]) => answer.gone).map(([id]) => id)))
    })
    return () => { live = false }
  }, [sent, generation, files])
  return gone
}
