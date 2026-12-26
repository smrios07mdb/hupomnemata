/*
 * The breathing session length (P14): one stepper, used in the reminder
 * panel, in the main view's Breathe row and in Settings. There is one value
 * per Mac, the stored one; every step saves it, which sends it to the shell.
 */
import { useSyncExternalStore } from 'react'

import type { Meditation } from './meditation'
import { MAX_LENGTH, MIN_LENGTH, readMeditationPrefs } from './meditationPrefs'

const storedLength = () => readMeditationPrefs().length

/**
 * The stored length, not the snapshot's: with fast clicks the shell's answer
 * to an earlier one can land after a later one.
 */
export function useBreatheLength(meditation: Meditation): number {
  return useSyncExternalStore(meditation.subscribe, storedLength)
}

export default function BreatheLength({ meditation }: { meditation: Meditation }) {
  const length = useBreatheLength(meditation)
  const step = (by: 1 | -1) => {
    const prefs = readMeditationPrefs()
    void meditation.savePrefs({ ...prefs, length: prefs.length + by })
  }
  return (
    <div className="mb-step" role="group" aria-label="Breathing length">
      <button
        type="button"
        aria-label="Shorter breathing session"
        disabled={length <= MIN_LENGTH}
        onClick={() => step(-1)}
      >
        −
      </button>
      <span className="mb-val">{length} min</span>
      <button
        type="button"
        aria-label="Longer breathing session"
        disabled={length >= MAX_LENGTH}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  )
}

/** Under the focus header while no reminder shows and no session runs. */
export function BreatheRow({ meditation }: { meditation: Meditation }) {
  const { snapshot } = useSyncExternalStore(meditation.subscribe, meditation.getState)
  if (snapshot.status !== 'none') return null
  return (
    <section className="mb-focus mb-focus-idle" aria-label="Breathe">
      <span className="mb-lab">Breathe</span>
      <BreatheLength meditation={meditation} />
      <button
        type="button"
        className="mb-fbtn"
        aria-label="Start breathing"
        onClick={() => void meditation.startSession()}
      >
        Start
      </button>
    </section>
  )
}
