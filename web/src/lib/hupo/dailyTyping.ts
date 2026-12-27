// Fork (daily-note-both-sides): what is typed into a day's draft is an ordinary edit of
// the note's document, made after the note is created from the template alone. Every
// device then creates the same body, so what two of them type before they sync merges.
import { db } from '../db'
import { mutate } from '../ops'
import { loadRichText } from '../docfields'
import type { RNode } from '../richtext'

/** Puts `text` at the end of the last text block of `nodes`, in a new paragraph when they end in none. */
function append(nodes: RNode[], text: string, pushRun: typeof import('../richtext').pushRun): void {
  let last = nodes.at(-1)
  while (last?.content) last = last.content.at(-1)
  if (last?.runs) pushRun(last.runs, text, {})
  else nodes.push({ type: 'paragraph', attrs: {}, runs: [{ text, marks: {} }] })
}

/**
 * Writes what `typed` answers on a line of its own at the end of note `id`. It is read
 * again after each write, so keys pressed meanwhile go in too, at the end of that line.
 */
export async function writeTyped(id: string, typed: () => string): Promise<void> {
  const rt = await loadRichText()
  let done = 0
  for (;;) {
    const note = await db.notes.get(id)
    const all = typed()
    if (all.length === done) return
    // A document this build cannot read, or a text with no document, is not written over.
    const doc = note && (note.notes_doc || !note.description) ? rt.decodeDoc(note.notes_doc ?? '') : null
    if (!doc) return
    const body = rt.activeBody(doc)
    const text = all.slice(done)
    if (done === 0) {
      // Parsed as Markdown, as pasted text is; the parser drops the spaces at the end.
      const nodes = rt.parseMarkdown(text.trimEnd())
      const spaces = text.slice(text.trimEnd().length)
      if (spaces) append(nodes, spaces, rt.pushRun)
      doc.transact(() => rt.insertModel(body, body.length, nodes))
    } else {
      const nodes = rt.toModel(body)
      append(nodes, text, rt.pushRun)
      doc.transact(() => rt.updateBody(body, nodes))
    }
    await mutate('note', id, { notes_doc: rt.encodeDoc(doc) })
    done = all.length
  }
}
