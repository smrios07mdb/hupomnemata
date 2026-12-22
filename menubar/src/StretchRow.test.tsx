import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./native', () => ({ stretchOpen: vi.fn(), watchPopover: () => () => {} }))

import StretchRow from './StretchRow'
import { saveStretch, STARTING_VIDEOS } from './stretch'

beforeEach(() => localStorage.clear())

describe('the Stretch row', () => {
  it('lists name and length, and one click opens that video once', () => {
    const open = vi.fn()
    render(<StretchRow open={open} />)
    expect(screen.queryByRole('list')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Videos' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: /MadFit.*11 min/ }))
    expect(open.mock.calls).toEqual([['yLDAHd_C7G0']])
    // The list closes behind it.
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('reads the stored list each time it opens', () => {
    render(<StretchRow open={vi.fn()} />)
    saveStretch([{ ...STARTING_VIDEOS[0], name: 'Mine', minutes: null }])
    fireEvent.click(screen.getByRole('button', { name: 'Videos' }))
    expect(screen.getByRole('listitem')).toHaveTextContent(/^Mine$/)
    // A cut name can be read on hover.
    expect(screen.getByTitle('Mine')).toHaveTextContent('Mine')
  })

  it('says where to add one when the list is empty', () => {
    saveStretch([])
    render(<StretchRow open={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Videos' }))
    expect(screen.getByText('Add a video in Settings.')).toBeInTheDocument()
  })
})
