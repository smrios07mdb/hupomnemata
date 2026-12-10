// Hupomnemata P8c (hupo-blocked-page-sw): the worker leaves /hupo/ navigations to the server.
import { describe, expect, it } from 'vitest'
import { HUPO_SERVER_PAGES } from './swPaths'

const matches = (path: string) => HUPO_SERVER_PAGES.some((re) => re.test(path))

describe('HUPO_SERVER_PAGES', () => {
  it('names the blocked page', () => {
    expect(matches('/hupo/blocked.html')).toBe(true)
  })

  it.each(['/', '/hupo', '/t/x', '/api/v1/tasks', '/hupomnemata'])('leaves %s to the rest of the worker', (path) => {
    expect(matches(path)).toBe(false)
  })
})
