import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import BreatheLength from './BreatheLength'
import { createMeditation, type MeditationBackend } from './meditation'
import { DEFAULT_MEDITATION, MEDITATION_KEY, readMeditationPrefs } from './meditationPrefs'

const store = (over: object) =>
  localStorage.setItem(MEDITATION_KEY, JSON.stringify({ ...DEFAULT_MEDITATION, ...over }))

function setup(over: object = {}) {
  store(over)
  const none = async () => null
  const configure = vi.fn<MeditationBackend['configure']>(none)
  const meditation = createMeditation({
    state: none,
    configure,
    start: none,
    snooze: none,
    skip: none,
    end: none,
    watch: () => () => {},
  })
  render(<BreatheLength meditation={meditation} />)
  return { configure, meditation }
}

const group = () => screen.getByRole('group', { name: 'Breathing length' })
const shorter = () => screen.getByRole('button', { name: 'Shorter breathing session' })
const longer = () => screen.getByRole('button', { name: 'Longer breathing session' })

describe('BreatheLength (P14)', () => {
  beforeEach(() => localStorage.clear())

  it('shows the stored length in a named group', () => {
    setup({ length: 7 })
    expect(within(group()).getByText('7 min')).toBeInTheDocument()
    expect(within(group()).getAllByRole('button')).toEqual([shorter(), longer()])
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('steps by one minute, saved and sent at once, the other settings kept', async () => {
    const { configure } = setup({ length: 5, every: 45, pauseSpotify: false })
    fireEvent.click(longer())
    expect(within(group()).getByText('6 min')).toBeInTheDocument()
    expect(readMeditationPrefs()).toMatchObject({ length: 6, every: 45, pauseSpotify: false })
    expect(configure).toHaveBeenLastCalledWith(
      expect.objectContaining({ length: 6, pauseSpotify: false }),
    )
    fireEvent.click(shorter())
    fireEvent.click(shorter())
    expect(within(group()).getByText('4 min')).toBeInTheDocument()
    expect(configure).toHaveBeenLastCalledWith(expect.objectContaining({ length: 4 }))
    expect(configure).toHaveBeenCalledTimes(3)
    await act(async () => {})
  })

  it('an older answer from the shell does not move it back (D7)', async () => {
    const { configure, meditation } = setup({ length: 5 })
    const answers: Array<() => void> = []
    configure.mockImplementation(
      (c) =>
        new Promise((done) =>
          answers.push(() => done({ ...meditation.getState().snapshot, length: c.length })),
        ),
    )
    fireEvent.click(longer())
    fireEvent.click(longer())
    await act(async () => answers[0]())
    expect(within(group()).getByText('7 min')).toBeInTheDocument()
    fireEvent.click(longer())
    expect(readMeditationPrefs().length).toBe(8)
    await act(async () => answers.slice(1).forEach((a) => a()))
    expect(within(group()).getByText('8 min')).toBeInTheDocument()
  })

  it('shorter is disabled at 1', () => {
    setup({ length: 2 })
    expect(shorter()).toBeEnabled()
    fireEvent.click(shorter())
    expect(shorter()).toBeDisabled()
    expect(longer()).toBeEnabled()
  })

  it('longer is disabled at 60', () => {
    setup({ length: 59 })
    fireEvent.click(longer())
    expect(within(group()).getByText('60 min')).toBeInTheDocument()
    expect(longer()).toBeDisabled()
    expect(shorter()).toBeEnabled()
  })
})
