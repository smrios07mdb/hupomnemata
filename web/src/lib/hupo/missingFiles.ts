// Hupomnemata fork only (not upstream).
//
// After a restore from a backup, a device can hold an entry marked uploaded
// whose file the server no longer has: the server claims the files it kept, and
// leaves the others unmarked. Ask the server, so the item says so before it is
// opened.
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { contentUrl } from '../attachments'
import { db } from '../db'
import { fetchWithTimeout } from '../http'
import type { Attachment } from '../types'

const NONE: ReadonlySet<string> = new Set()

/** The ids in rows whose file the server says it does not have. */
export function useFilesGone(rows: Attachment[], blobs: ReadonlyMap<string, unknown>): ReadonlySet<string> {
  // While changes wait to be sent (as after a restore), the server may not know an entry yet.
  const sent = useLiveQuery(() => db.outbox.count().then((n) => n === 0), [], false)
  // A file this device holds opens from here, so the server's copy does not matter.
  const ids = rows.filter((a) => !a.url && a.uploaded_at && !blobs.has(a.id)).map((a) => a.id).join(' ')
  const [gone, setGone] = useState(NONE)
  useEffect(() => {
    if (!sent || !ids) return
    let live = true
    void Promise.all(ids.split(' ').map(async (id) => {
      // No answer (offline) says nothing about the file.
      const res = await fetchWithTimeout(contentUrl(id), { method: 'HEAD', credentials: 'same-origin' }).catch(() => null)
      return res?.status === 404 ? id : null
    })).then((found) => { if (live) setGone(new Set(found.filter((id) => id !== null))) })
    return () => { live = false }
  }, [sent, ids])
  return gone
}
