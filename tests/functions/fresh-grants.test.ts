import { beforeEach, describe, expect, it, vi } from 'vitest'

// The handlers build responses with the request helpers, which read Deno's environment as they load.
vi.hoisted(() => {
  ;(globalThis as Record<string, unknown>).Deno = { env: { get: () => undefined } }
})

import { callerTeams, forgetCallerContexts, noteRights } from '../../supabase/functions/_shared/permissions.ts'
import { setAuditors } from '../../supabase/functions/audit_administration/changes.ts'
import { callerOf } from '../../supabase/functions/board_administration/context.ts'

// Anything that gives lasting access checks the caller's rights as the database has them now, never the
// copy a function instance kept: someone just demoted mustn't turn the old rights into lasting ones.

// A database whose answer about the caller can change between calls, noting what was saved.
function database(globalAdmin: boolean) {
  const state = { globalAdmin, saved: [] as string[] }
  const serviceClient = {
    rpc: async (name: string) => {
      if (name === 'caller_context') {
        return { data: { globalAdmin: state.globalAdmin, teams: [], levels: {}, organisation: null, access: {} }, error: null }
      }
      state.saved.push(name)
      return { data: null, error: null }
    },
    from: () => ({ select: () => ({ in: () => ({ eq: async () => ({ data: [{ id: ME }], error: null }) }) }) }),
  }
  return { state, serviceClient }
}

const ME = '11111111-1111-4111-8111-111111111111'

describe('choosing the auditors', () => {
  beforeEach(() => forgetCallerContexts())

  it('refuses someone demoted since their rights were kept', async () => {
    const { state, serviceClient } = database(true)
    // The entry read them while they were still a global admin.
    const teams = await callerTeams(serviceClient as never, ME)
    expect(teams.globalAdmin).toBe(true)
    state.globalAdmin = false
    const request = new Request('https://x.supabase.co/functions/v1/audit_administration', { method: 'POST' })
    const response = await setAuditors({ request, serviceClient, callerId: ME, teams, payload: { personIds: [ME] } } as never)
    expect(response.status).toBe(403)
    expect(state.saved).toEqual([])
  })

  it('lets a global admin choose them', async () => {
    const { state, serviceClient } = database(true)
    const teams = await callerTeams(serviceClient as never, ME)
    const request = new Request('https://x.supabase.co/functions/v1/audit_administration', { method: 'POST' })
    const response = await setAuditors({ request, serviceClient, callerId: ME, teams, payload: { personIds: [ME] } } as never)
    expect(response.status).toBe(200)
    expect(state.saved).toEqual(['replace_auditors'])
  })
})

describe("a board change's caller", () => {
  beforeEach(() => forgetCallerContexts())

  it('is read fresh, so a just-demoted admin no longer manages the board', async () => {
    const { state, serviceClient } = database(true)
    const withGroups = {
      ...serviceClient,
      from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
    }
    expect((await callerOf(withGroups as never, ME)).globalAdmin).toBe(true)
    state.globalAdmin = false
    // A read may still use the kept copy for a few seconds; a change never does.
    expect((await callerOf(withGroups as never, ME, true)).globalAdmin).toBe(false)
  })
})

describe('a read after a demotion elsewhere', () => {
  beforeEach(() => forgetCallerContexts())

  it('sees it at the next request, as the gate shows their rights version moved on', async () => {
    const { state, serviceClient } = database(true)
    noteRights(ME, 1)
    expect((await callerTeams(serviceClient as never, ME)).globalAdmin).toBe(true)
    // Another instance took the role away; this one never heard, but the database moved the version on.
    state.globalAdmin = false
    expect((await callerTeams(serviceClient as never, ME)).globalAdmin).toBe(true)
    noteRights(ME, 2)
    expect((await callerTeams(serviceClient as never, ME)).globalAdmin).toBe(false)
  })
})
