import { beforeEach, describe, expect, it } from 'vitest'
// The REAL server module, not a pinned copy: _shared/permissions.ts has no
// imports of its own, so the edge functions and this suite exercise the exact
// same gate. See tests/functions/validation.test.ts for the pattern.
import { ACCESS_NO_OWN_ENTITIES as NO_OWN } from '../../supabase/functions/_shared/vocabularies.ts'
import {
  callerContext,
  callerLevel,
  CONTEXT_SECONDS,
  callerTeams,
  forgetCallerContexts,
  isOwnRecord,
  LEVEL_ALL,
  LEVEL_OWN,
  maxLevel,
  noteRights,
  requirePermission,
  type PermissionRow,
} from '../../supabase/functions/_shared/permissions.ts'

const row = (read = 0, write = 0, del = 0): PermissionRow => ({
  read_level: read,
  write_level: write,
  delete_level: del,
})

describe('maxLevel', () => {
  it('is 0 with no rows', () => {
    expect(maxLevel([], 'read')).toBe(0)
  })

  it('takes the max across roles per action (union, Q3)', () => {
    const rows = [row(1, 0, 0), row(2, 1, 0)]
    expect(maxLevel(rows, 'read')).toBe(2)
    expect(maxLevel(rows, 'write')).toBe(1)
    expect(maxLevel(rows, 'delete')).toBe(0)
  })

  it('treats malformed levels as 0 rather than granting', () => {
    expect(maxLevel([{ read_level: 'yes', write_level: null, delete_level: undefined } as unknown as PermissionRow], 'read')).toBe(0)
  })
})

// Each test starts with nothing kept, since a context is kept per caller.
beforeEach(() => forgetCallerContexts())

// The caller's context as caller_context returns it, with one entity's levels.
const contextOf = (entity: string, levels: PermissionRow | null, extra: Record<string, unknown> = {}) => ({
  globalAdmin: false,
  teams: [],
  levels: levels ? { [entity]: { read: levels.read_level, write: levels.write_level, delete: levels.delete_level } } : {},
  organisation: null,
  access: { addedIds: [], sharedIds: [] },
  ...extra,
})

// A stand-in for the supabase-js client's .rpc(): callerLevel reads the
// caller's context, ONE call to caller_context.
function stubClient(result: { data?: unknown[]; error?: { message: string } }) {
  return {
    rpc(name: string, args: Record<string, unknown>) {
      expect(name).toBe('caller_context')
      expect(args).toMatchObject({ p_user: expect.any(String) })
      const rows = result.data as PermissionRow[] | undefined
      return Promise.resolve({ data: result.error ? null : contextOf('Clients', rows?.[0] ?? null), error: result.error ?? null })
    },
  }
}

describe('callerLevel / requirePermission', () => {
  const caller = 'user-1'

  it('fails closed on the zero row (no roles, or every held role disabled)', async () => {
    const client = stubClient({ data: [row(0, 0, 0)] })
    expect(await callerLevel(client, caller, 'Clients', 'read')).toBe(0)
    const denied = await requirePermission(client, caller, 'Clients', 'read')
    expect(denied).toMatchObject({ ok: false, status: 403 })
  })

  it('fails closed when the RPC itself errors', async () => {
    const client = stubClient({ error: { message: 'connection reset' } })
    expect(await callerLevel(client, caller, 'Clients', 'read')).toBe(0)
  })

  it('grants on Own (1) and All (2) alike, and reports WHICH', async () => {
    // Both are yes to "may you?"; the level is what a scoping caller reads to
    // answer "which ones?". Callers that only gate keep reading .ok.
    const client = stubClient({ data: [row(1, 2, 0)] })
    expect(await requirePermission(client, caller, 'Clients', 'read')).toEqual({ ok: true, level: 1 })
    expect(await requirePermission(client, caller, 'Clients', 'write')).toEqual({ ok: true, level: 2 })
    const denied = await requirePermission(client, caller, 'Clients', 'delete')
    expect(denied).toMatchObject({ ok: false, status: 403 })
    if (!denied.ok) expect(denied.error).toContain('Clients')
  })
})

describe('isOwnRecord', () => {
  const me = 'user-me'
  const them = 'user-them'

  it('is mine when I own it, whoever created it', () => {
    expect(isOwnRecord(me, them, me)).toBe(true)
  })

  it('is NOT mine when someone else owns it, even if I created it', () => {
    // Ownership transfers and creation does not: a record I raised and handed
    // over belongs to whoever holds it now.
    expect(isOwnRecord(them, me, me)).toBe(false)
  })

  it('falls back to the creator only when NOBODY owns it', () => {
    // Owner fields are optional; without this, creating a record and forgetting
    // to set an owner would hide it from the person who just made it.
    expect(isOwnRecord(null, me, me)).toBe(true)
    expect(isOwnRecord(null, them, me)).toBe(false)
  })

  it('belongs to no one when the owner has no login and nobody created it', () => {
    expect(isOwnRecord(null, null, me)).toBe(false)
  })
})

describe('the level travelling with the verdict', () => {
  const rows = (read: number) => [{ read_level: read, write_level: 0, delete_level: 0 }]
  const clientAt = (read: number) => ({ rpc: async () => ({ data: contextOf('Opportunities', rows(read)[0]), error: null }) })

  it('grants at Own and at All, and says which', async () => {
    // Both are "yes" to may-you; only the level says which records.
    const own = await requirePermission(clientAt(LEVEL_OWN), 'u', 'Opportunities', 'read')
    forgetCallerContexts()
    const all = await requirePermission(clientAt(LEVEL_ALL), 'u', 'Opportunities', 'read')
    expect(own).toEqual({ ok: true, level: LEVEL_OWN })
    expect(all).toEqual({ ok: true, level: LEVEL_ALL })
  })

  it('still refuses at None', async () => {
    const none = await requirePermission(clientAt(0), 'u', 'Opportunities', 'read')
    expect(none.ok).toBe(false)
  })
})

describe('the entities Own cannot scope', () => {
  // Pinned so adding an entity here without access_role_administration's own
  // list fails, rather than silently granting a scope no code honours.
  it('is the pinned list', () => {
    expect([...NO_OWN]).toEqual(['Users & Access Roles', 'Organisation', 'AI Assistants', 'Lists', 'Form Fields', 'Folder Templates', 'Groups'])
  })

  it('covers only entities with nothing to resolve ownership through', () => {
    // The scoped entities must NOT appear: each has a real owner to resolve to.
    for (const scoped of ['Clients', 'Engagements', 'Users', 'Documents']) {
      expect(NO_OWN).not.toContain(scoped)
    }
  })
})

// The teams a caller is in, and whether they are a global admin.
describe('callerTeams', () => {
  const svc = (adminWrite: number, rows: Array<{ team_id: string; role: string }> | null) =>
    ({
      rpc: async () => (rows === null
        ? { data: null, error: { message: 'boom' } }
        : { data: contextOf('Users & Access Roles', row(0, adminWrite, 0), { globalAdmin: adminWrite >= 2, teams: rows.map((r) => ({ teamId: r.team_id, role: r.role })) }), error: null }),
    }) as any

  it('lists the teams and the ones the caller runs', async () => {
    expect(await callerTeams(svc(0, [{ team_id: 't1', role: 'team_admin' }, { team_id: 't2', role: 'member' }]), 'u')).toEqual({
      globalAdmin: false,
      teamIds: ['t1', 't2'],
      adminTeamIds: ['t1'],
    })
  })

  it('marks a Users & Access Roles writer as a global admin', async () => {
    expect((await callerTeams(svc(2, []), 'u')).globalAdmin).toBe(true)
  })

  it('keeps a caller for a while, so a request reads them once', async () => {
    let asked = 0
    const client = { rpc: async () => { asked++; return { data: contextOf('Clients', row(2, 0, 0)), error: null } } }
    noteRights('kept', 1)
    await callerLevel(client, 'kept', 'Clients', 'read')
    await callerTeams(client, 'kept')
    expect(asked).toBe(1)
  })

  it('fails closed to no teams when membership cannot be read', async () => {
    expect(await callerTeams(svc(0, null), 'u')).toEqual({ globalAdmin: false, teamIds: [], adminTeamIds: [] })
  })
})

describe('rights read fresh for a change', () => {
  // A client whose answer can be changed between calls, counting how often the database is asked.
  function switchable(globalAdmin: boolean) {
    const state = { globalAdmin, calls: 0 }
    const client = {
      rpc: async () => {
        state.calls++
        return { data: contextOf('Clients', null, { globalAdmin: state.globalAdmin, teams: [{ teamId: 't1', role: state.globalAdmin ? 'team_admin' : 'member' }] }), error: null }
      },
    }
    return { state, client }
  }

  it('keeps a context only a few seconds', () => {
    expect(CONTEXT_SECONDS).toBeLessThanOrEqual(5)
  })

  it('answers a read from the kept copy, but a fresh one from the database', async () => {
    const { state, client } = switchable(true)
    noteRights('u', 1)
    expect((await callerTeams(client, 'u')).globalAdmin).toBe(true)
    // Demoted elsewhere: the kept copy still says admin, a fresh read does not.
    state.globalAdmin = false
    expect((await callerTeams(client, 'u')).globalAdmin).toBe(true)
    const fresh = await callerTeams(client, 'u', true)
    expect(fresh.globalAdmin).toBe(false)
    expect(fresh.adminTeamIds).toEqual([])
    expect(state.calls).toBe(2)
    // And what follows in the same request sees the fresh answer.
    expect((await callerContext(client, 'u'))?.globalAdmin).toBe(false)
  })

  it("doesn't let a read that started before a forget put its older answer back", async () => {
    let release: (value: unknown) => void = () => {}
    const slow = {
      rpc: () => new Promise((resolve) => { release = resolve }),
    }
    noteRights('u', 1)
    const pending = callerContext(slow as never, 'u')
    forgetCallerContexts()
    release({ data: contextOf('Clients', null, { globalAdmin: true }), error: null })
    expect((await pending)?.globalAdmin).toBe(true)
    // The old answer wasn't kept: the next read asks again.
    const { state, client } = switchable(false)
    expect((await callerContext(client, 'u'))?.globalAdmin).toBe(false)
    expect(state.calls).toBe(1)
  })
})

describe("the caller's rights version", () => {
  // A client whose answer can be changed between calls, counting how often the database is asked.
  function switchable(globalAdmin: boolean) {
    const state = { globalAdmin, calls: 0 }
    const client = {
      rpc: async () => {
        state.calls++
        return { data: contextOf('Clients', null, { globalAdmin: state.globalAdmin }), error: null }
      },
    }
    return { state, client }
  }

  it('reads again as soon as the gate shows a new version, kept seconds or not', async () => {
    const { state, client } = switchable(true)
    noteRights('v1', 7)
    expect((await callerContext(client, 'v1'))?.globalAdmin).toBe(true)
    expect((await callerContext(client, 'v1'))?.globalAdmin).toBe(true)
    expect(state.calls).toBe(1)
    // Demoted in another instance: the database moved their version on, and this instance's next request sees it.
    state.globalAdmin = false
    noteRights('v1', 8)
    expect((await callerContext(client, 'v1'))?.globalAdmin).toBe(false)
    expect(state.calls).toBe(2)
  })

  it('keeps nothing when the gate sends no version (a database before versions)', async () => {
    const { state, client } = switchable(true)
    noteRights('v2', 3)
    await callerContext(client, 'v2')
    noteRights('v2', undefined)
    await callerContext(client, 'v2')
    await callerContext(client, 'v2')
    expect(state.calls).toBe(3)
  })

  it("doesn't let a gate answer that arrives late bring back an older version", async () => {
    const { state, client } = switchable(true)
    noteRights('v3', 4)
    await callerContext(client, 'v3')
    // A newer request's gate saw the change, then an older request's answer came in after it.
    state.globalAdmin = false
    noteRights('v3', 5)
    noteRights('v3', 4)
    expect((await callerContext(client, 'v3'))?.globalAdmin).toBe(false)
    expect(state.calls).toBe(2)
  })

  it('keeps an answer under the version seen before it was read, never one seen during the read', async () => {
    let release: (value: unknown) => void = () => {}
    const slow = { rpc: () => new Promise((resolve) => { release = resolve }) }
    noteRights('v4', 1)
    const pending = callerContext(slow as never, 'v4')
    // The version moved on while the read was out: what it brings back may be from before the change.
    noteRights('v4', 2)
    release({ data: contextOf('Clients', null, { globalAdmin: true }), error: null })
    await pending
    const { state, client } = switchable(false)
    expect((await callerContext(client, 'v4'))?.globalAdmin).toBe(false)
    expect(state.calls).toBe(1)
  })
})
