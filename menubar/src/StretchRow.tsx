/*
 * The Stretch row (`hupo-menubar-stretch`): a button that opens the list of
 * videos, and one click on a video. The shell opens it in the default browser,
 * pauses Spotify and hides the popover; nothing plays in here.
 */
import { useEffect, useState } from 'react'

import { stretchOpen, watchPopover } from './native'
import { readStretch } from './stretch'

export default function StretchRow({
  open = stretchOpen,
}: {
  /** The shell's side. Injected for tests. */
  open?: (id: string) => void
}) {
  const [shown, setShown] = useState(false)
  // Read when the list opens: Settings may have changed it since.
  const [videos, setVideos] = useState(readStretch)

  // The next show starts closed.
  useEffect(
    () =>
      watchPopover((visible) => {
        if (!visible) setShown(false)
      }),
    [],
  )

  function toggle() {
    setVideos(readStretch())
    setShown((s) => !s)
  }

  return (
    <section className={shown ? 'mb-stretch mb-stretch-open' : 'mb-stretch'} aria-label="Stretch">
      <div className="mb-stretch-head">
        <svg className="mb-art mb-stretch-art" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="16.5" cy="7" r="2.6" />
          <path d="M6 7.5c3 3.5 5.5 4.5 8.5 4.5s5-2 7-5M14.5 12c.5 3 .5 4.5-.5 7l-5 4.5M14.2 18.5l5.3 5" />
        </svg>
        <span className="mb-lab">Stretch</span>
        <button type="button" className="mb-fbtn" aria-expanded={shown} onClick={toggle}>
          {shown ? 'Close' : 'Videos'}
        </button>
      </div>
      {!shown ? null : videos.length === 0 ? (
        <p className="mb-empty">Add a video in Settings.</p>
      ) : (
        <ul className="mb-videos">
          {videos.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                className="mb-video"
                onClick={() => {
                  setShown(false)
                  open(v.id)
                }}
              >
                <span className="mb-video-name" title={v.name}>
                  {v.name}
                </span>
                {v.minutes === null ? null : <span className="mb-video-len">{v.minutes} min</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
