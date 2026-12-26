// Fork (restored-note-files): a note's document pointed at new attachment ids, for a
// note copied with its files. Loaded with lib/richtext (Yjs) only, never at first load.
import * as Y from 'yjs'
import { activeBody, decodeDoc, encodeDoc } from '../richtext'

const PREFIX = 'attachment:'

/**
 * The document with its visible body's image blocks, and its links to `attachment:<id>`
 * (how an image within a line of text is held), renamed. All else stays as it was; an
 * unreadable value, or none, is returned as is.
 */
export function renameAttachments(value: string, renamed: ReadonlyMap<string, string>): string {
  const doc = value ? decodeDoc(value) : null
  if (!doc) return value
  const inText = (text: Y.XmlText) => {
    let at = 0
    for (const d of text.toDelta() as { insert: unknown; attributes?: { link?: { href?: unknown } } }[]) {
      const length = typeof d.insert === 'string' ? d.insert.length : 1
      const href = d.attributes?.link?.href
      const next = typeof href === 'string' && href.startsWith(PREFIX) ? renamed.get(href.slice(PREFIX.length)) : undefined
      if (next) text.format(at, length, { link: { ...d.attributes?.link, href: PREFIX + next } })
      at += length
    }
  }
  const walk = (parent: Y.XmlFragment | Y.XmlElement) => {
    for (const child of parent.toArray() as (Y.XmlElement | Y.XmlText)[]) {
      if (child instanceof Y.XmlText) inText(child)
      else if (child.nodeName !== 'image') walk(child)
      else {
        const next = renamed.get(String(child.getAttribute('id')))
        if (next) child.setAttribute('id', next)
      }
    }
  }
  doc.transact(() => walk(activeBody(doc)))
  return encodeDoc(doc)
}
