/*
 * The scratchpad tab (chunk 93, D2–D5): one ruled textarea, a live count and
 * Send. The draft is saved to `hup:mb:scratch` on every input and restored
 * at start. ⌘↵ sends, Esc hides the popover, ↵ is a new line. The send
 * itself is `sendScratch` (`ot/scratch.ts`, Hupomnemata P6), run by the
 * caller; it saves the pad as lines leave it.
 */
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'

import {
  footerCount,
  nonEmptyLines,
  readDraft,
  saveDraft,
  type ScratchResult,
} from './ot/scratch'

export default function Scratchpad({
  send,
  hotkeyError,
  focusSeq,
  onHide,
}: {
  send: (text: string) => Promise<ScratchResult>
  /** e.g. `⌥H is taken by another app`. */
  hotkeyError: string | null
  /** Bumped by the hotkey: focus the pad, caret at the end. */
  focusSeq: number
  onHide: () => void
}) {
  const [text, setText] = useState(readDraft)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const padRef = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const pad = padRef.current
    if (focusSeq === 0 || !pad) return
    pad.focus()
    pad.setSelectionRange(pad.value.length, pad.value.length)
  }, [focusSeq])

  const lines = nonEmptyLines(text).length
  const count = footerCount(text)
  const disabled = sending || lines === 0

  function update(next: string) {
    setText(next)
    saveDraft(next)
  }

  async function submit() {
    if (disabled) return
    setSending(true)
    try {
      const r = await send(text)
      update(r.leftover)
      setResult(r.result)
    } catch (e) {
      console.error('menubar: scratchpad send failed', e instanceof Error ? e.message : e)
      // The pad keeps what was not sent (sendScratch saved it).
      setText(readDraft())
      setResult('Could not save — retry')
    } finally {
      setSending(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape') {
      // The draft is already saved.
      e.preventDefault()
      onHide()
    } else if (e.key === 'Enter' && e.metaKey) {
      e.preventDefault()
      void submit()
    }
  }

  return (
    <>
      <div className="mb-sec mb-pad">
        <textarea
          ref={padRef}
          className="mb-pad-ta"
          aria-label="Scratchpad"
          spellCheck={false}
          value={text}
          readOnly={sending}
          onChange={(e) => {
            update(e.target.value)
            setResult(null)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="mb-pad-foot">
        <div className="mb-pc">
          <span role="status">{result ?? count}</span>
          {hotkeyError ? (
            <span className="mb-pc-warn">{hotkeyError}</span>
          ) : null}
        </div>
        <button
          type="button"
          className="mb-send"
          disabled={disabled}
          onClick={() => void submit()}
        >
          Send <kbd aria-hidden="true">⌘↵</kbd>
        </button>
      </div>
    </>
  )
}
