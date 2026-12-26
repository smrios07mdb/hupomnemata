import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { fakeServer } from './ot/fakeServer'
import SignIn, { BAD_URL_MESSAGE, READ_ONLY_MESSAGE, REJECTED_MESSAGE } from './SignIn'

function meServer(scope: string, status = 200) {
  return fakeServer((c) =>
    c.path === '/api/v1/me'
      ? status === 200
        ? { body: { user: { id: 'u' }, auth: { scope }, keep_open_subtasks: false } }
        : { status, body: { error: { code: 'unauthorized', message: 'x' } } }
      : undefined,
  )
}

async function signIn(fetchImpl: typeof fetch, server?: string) {
  const user = userEvent.setup()
  const onSignedIn = vi.fn().mockResolvedValue(undefined)
  render(<SignIn initialServer={null} notice={null} onSignedIn={onSignedIn} fetchImpl={fetchImpl} />)
  if (server !== undefined) {
    await user.clear(screen.getByLabelText('Server'))
    await user.type(screen.getByLabelText('Server'), server)
  }
  await user.type(screen.getByLabelText('API token'), 'ot_secret')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  return onSignedIn
}

describe('menubar SignIn (Hupomnemata P6, D6)', () => {
  it('prefills the server and signs in with a full token', async () => {
    const { calls, fetchImpl } = meServer('full')
    const onSignedIn = await signIn(fetchImpl)
    expect(calls[0].headers.Authorization).toBe('Bearer ot_secret')
    expect(onSignedIn).toHaveBeenCalledWith(
      'https://hupomnemata.fly.dev',
      'ot_secret',
      expect.objectContaining({ auth: { scope: 'full' } }),
    )
  })

  it('refuses a read token and stores nothing', async () => {
    const { fetchImpl } = meServer('read')
    const onSignedIn = await signIn(fetchImpl)
    expect(await screen.findByText(READ_ONLY_MESSAGE)).toBeInTheDocument()
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('a token the server refuses', async () => {
    const { fetchImpl } = meServer('full', 401)
    const onSignedIn = await signIn(fetchImpl)
    expect(await screen.findByText(REJECTED_MESSAGE)).toBeInTheDocument()
    expect(onSignedIn).not.toHaveBeenCalled()
  })

  it('takes only https, or http on this Mac', async () => {
    const { calls, fetchImpl } = meServer('full')
    await signIn(fetchImpl, 'http://example.com')
    expect(await screen.findByText(BAD_URL_MESSAGE)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })

  it('shows why it is back', () => {
    render(<SignIn initialServer="https://x.example" notice="Token no longer valid" onSignedIn={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Token no longer valid')
    expect(screen.getByLabelText('Server')).toHaveValue('https://x.example')
  })
})
