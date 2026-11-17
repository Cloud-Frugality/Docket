import { describe, expect, it } from 'vitest'
// The REAL server module, not a pinned copy: _shared/permissions.ts has no
// imports of its own, so the edge functions and this suite exercise the exact
// same gate. See tests/functions/validation.test.ts for the pattern.
import { ACCESS_NO_OWN_ENTITIES as NO_OWN } from '../../src/lib/constants'
import {
  callerLevel,
  callerTeams,
  isOwnRecord,
  LEVEL_ALL,
  LEVEL_OWN,
  maxLevel,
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

// A stand-in for the supabase-js client's .rpc(): callerLevel makes ONE call
// to caller_permission_levels, so the stub returns that call's
// row(s) — the SQL aggregate always yields exactly one row (zeros when the
// user has no roles / only disabled ones).
function stubClient(result: { data?: unknown[]; error?: { message: string } }) {
  return {
    rpc(name: string, args: Record<string, unknown>) {
      expect(name).toBe('caller_permission_levels')
      expect(args).toMatchObject({ p_entity: expect.any(String), p_user: expect.any(String) })
      return Promise.resolve({ data: result.data ?? null, error: result.error ?? null })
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
  const clientAt = (read: number) => ({ rpc: async () => ({ data: rows(read), error: null }) })

  it('grants at Own and at All, and says which', async () => {
    // Both are "yes" to may-you; only the level says which records.
    const own = await requirePermission(clientAt(LEVEL_OWN), 'u', 'Opportunities', 'read')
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
  // Mirrors ACCESS_NO_OWN_ENTITIES in src/lib/constants.ts and NO_OWN_ENTITIES
  // in access_role_administration. Pinned here so adding an entity to one
  // without the other fails rather than silently granting a scope no code
  // honours.
  it('is the list both sides agree on', () => {
    expect([...NO_OWN]).toEqual(['Rate Cards', 'Bug Reports', 'Users & Access Roles', 'Templates'])
  })

  it('covers only entities with nothing to resolve ownership through', () => {
    // The scoped entities must NOT appear: each has a real owner to resolve to.
    for (const scoped of ['Clients', 'Engagements', 'Users', 'Feature Requests', 'Documents']) {
      expect(NO_OWN).not.toContain(scoped)
    }
  })
})

// The teams a caller is in, and whether they are a global admin.
describe('callerTeams', () => {
  const svc = (adminWrite: number, rows: Array<{ team_id: string; role: string }> | null) =>
    ({
      rpc: async () => ({ data: [{ read_level: 0, write_level: adminWrite, delete_level: 0 }], error: null }),
      from: () => ({
        select: () => ({ eq: async () => (rows === null ? { data: null, error: { message: 'boom' } } : { data: rows, error: null }) }),
      }),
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

  it('fails closed to no teams when membership cannot be read', async () => {
    expect(await callerTeams(svc(0, null), 'u')).toEqual({ globalAdmin: false, teamIds: [], adminTeamIds: [] })
  })
})
