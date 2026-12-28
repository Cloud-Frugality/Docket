import { beforeEach, describe, expect, it, vi } from 'vitest'

// The handlers reach the request helpers, which read Deno's environment as they load. There is no Deno here,
// so it gets an empty one first.
vi.hoisted(() => {
  ;(globalThis as Record<string, unknown>).Deno = { env: { get: () => undefined } }
})

import { handleSetPlaceHold } from '../../supabase/functions/document_administration/file-changes.ts'
import { handleFacts, handleHistory } from '../../supabase/functions/document_administration/reads.ts'
import { handleVersions } from '../../supabase/functions/document_administration/lists.ts'
import { handleApproval } from '../../supabase/functions/document_administration/approvals.ts'
import { handleAccess } from '../../supabase/functions/document_administration/access.ts'
import { readItem } from '../../supabase/functions/audit_administration/reads.ts'
import { placeRef, UNSEEN_PLACE } from '../../supabase/functions/_shared/place-refs.ts'
import { handleRemovalCheck } from '../../supabase/functions/_shared/document-handlers.ts'
import { clientDocumentConfig } from '../../supabase/functions/_shared/record-documents.ts'
import { forgetCallerContexts } from '../../supabase/functions/_shared/permissions.ts'

// What the Documents function does about the security review of 27 December 2026, on a stand-in database.

type Call = [method: string, args: unknown[]]
type Answer = { data?: unknown; error?: unknown }

/** A service client that answers each rpc and table query from the functions given, whatever is chained on them. */
function fake(answers: { rpc?: (name: string) => Answer | undefined; table?: (table: string, calls: Call[]) => Answer | undefined }) {
  const chain = (answer: (calls: Call[]) => Answer) => {
    const calls: Call[] = []
    const self: Record<string, unknown> = new Proxy({}, {
      get: (_, method: string) =>
        method === 'then'
          ? (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
            try {
              resolve({ data: null, error: null, ...answer(calls) })
            } catch (error) {
              reject(error)
            }
          }
          : (...args: unknown[]) => {
            calls.push([method, args])
            return self
          },
    })
    return self
  }
  const tables: [string, Call[]][] = []
  const client = {
    rpc: (name: string) => chain(() => {
      if (name === 'caller_context') return { data: context }
      const answer = answers.rpc?.(name)
      if (!answer) throw new Error(`unexpected rpc ${name}`)
      return answer
    }),
    from: (table: string) => chain((calls) => {
      tables.push([table, calls])
      const answer = answers.table?.(table, calls)
      if (!answer) throw new Error(`unexpected table ${table}`)
      return answer
    }),
  }
  return { client: client as never, tables }
}

const ME = '33333333-3333-4333-8333-333333333333'
const SOMEONE = '44444444-4444-4444-8444-444444444444'
const CLIENT = '11111111-1111-4111-8111-111111111111'
const FAMILY = '22222222-2222-4222-8222-222222222222'

// The caller's grants, set by each test before it asks.
let context: Record<string, unknown>
const grants = (levels: Record<string, { read?: number; write?: number; delete?: number }>) => {
  context = { active: true, globalAdmin: false, teams: [{ teamId: 't1', role: 'member' }], levels, organisation: {}, access: { addedIds: [], sharedIds: [] } }
}

const request = () => new Request('http://localhost/document_administration', { method: 'POST' })
const body = async (response: Response) => ({ status: response.status, ...(await response.json()) as Record<string, unknown> })

beforeEach(() => forgetCallerContexts())

describe('a hold on a whole client', () => {
  it('is refused to someone who can only view the client, whatever their role', async () => {
    grants({ Documents: { read: 2, write: 2, delete: 2 } })
    const { client, tables } = fake({
      rpc: (name) => (name === 'places_for' ? { data: { kind: 'client', id: CLIENT, team_id: 't1', record_id: CLIENT, seen: true, can_edit: false, locked: false } } : undefined),
    })
    const answer = await body(await handleSetPlaceHold({
      serviceClient: client, callerId: ME, request: request(), payload: { kind: 'client', id: CLIENT, on: false },
      caller: { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] }, readLevel: 2,
    }))
    expect(answer).toMatchObject({ status: 403, error: "You can't make changes to this client." })
    expect(tables.some(([table]) => table === 'clients')).toBe(false)
  })
})

describe('an uploader removing their own file', () => {
  const draft = { id: FAMILY, uploaded_by: ME, status: 'Draft', archived_at: null, record_id: CLIENT, family_id: FAMILY, created_at: new Date().toISOString() }
  const stored = { data: { storage_path: 'c1/a.pdf' } }
  const check = (client: never) => {
    const recordCtx = { serviceClient: client, callerId: ME, teams: { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] } }
    return handleRemovalCheck(recordCtx, clientDocumentConfig(recordCtx), request(), { documentId: FAMILY })
  }

  it("needs write on the client, as uploading did, not only read", async () => {
    grants({ Documents: { read: 2 }, Clients: { read: 2 } })
    const { client } = fake({
      rpc: (name) => (name === 'register_for' ? { data: draft } : undefined),
      table: (table) => (table === 'file_versions' ? stored : undefined),
    })
    expect(await body(await check(client))).toMatchObject({ status: 403, error: expect.stringContaining('Clients') })
  })

  it("at Clients write Own, only on a client they created", async () => {
    grants({ Documents: { read: 2 }, Clients: { read: 2, write: 1 } })
    const { client } = fake({
      rpc: (name) => (name === 'register_for' ? { data: draft } : undefined),
      table: (table) => (table === 'file_versions' ? stored : table === 'clients' ? { data: { created_by: SOMEONE } } : undefined),
    })
    expect(await body(await check(client))).toMatchObject({ status: 403, error: 'That client is not yours.' })
  })
})

describe('a file removed altogether', () => {
  const versions = [{ family_id: FAMILY, archived_at: '2026-12-01T00:00:00Z', uploaded_by: SOMEONE, file_uploaded_by: SOMEONE, version: 1, created_at: '2026-11-01T00:00:00Z' }]
  const params = new URLSearchParams({ record: 'client', familyId: FAMILY })
  const world = () => fake({
    rpc: (name) => (name === 'register_for' ? { data: versions } : undefined),
    table: (table) => (table === 'files' ? { data: { archived_at: '2026-12-01T00:00:00Z' } } : table === 'document_events' ? { data: [] } : undefined),
  })
  const reader = (client: never) => ({ serviceClient: client, callerId: ME, own: false, uploader: null, reach: [], teamId: null })

  it("is not there, nor its history, versions or facts, for someone the recycle bin doesn't show it to", async () => {
    grants({ Documents: { read: 2, delete: 0 } })
    expect((await handleHistory(reader(world().client), request(), params)).status).toBe(404)
    expect((await handleFacts(reader(world().client), request(), params)).status).toBe(404)
    expect(await body(await handleVersions(reader(world().client), request(), params))).toMatchObject({ status: 200, versions: [] })
  })

  it('keeps its history for whoever the recycle bin shows it to', async () => {
    grants({ Documents: { read: 2, delete: 2 } })
    expect(await body(await handleHistory(reader(world().client), request(), params))).toMatchObject({ status: 200, events: [] })
  })

  // The security review of 28 December 2026: its approval, its access list and its audit history held the same rule.
  const version = { ...versions[0], id: FAMILY, record: 'client', record_id: CLIENT, team_id: 't1', is_latest: true, path: [CLIENT, FAMILY], approval_state: 'none' }
  const removedWorld = () => fake({
    rpc: (name) => (name === 'register_for' ? { data: version } : undefined),
    table: (table) => (table === 'files' ? { data: { archived_at: '2026-12-01T00:00:00Z' } } : undefined),
  })
  const listWorld = () => fake({
    rpc: (name) => (name === 'register_for' ? { data: [version] } : undefined),
    table: (table) => (table === 'files' ? { data: { archived_at: '2026-12-01T00:00:00Z' } } : undefined),
  })
  const caller = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] }

  it("keeps its approval and its access list from someone the recycle bin doesn't show it to", async () => {
    grants({ Documents: { read: 2, write: 2, delete: 0 } })
    const approval = await handleApproval(reader(removedWorld().client), request(), new URLSearchParams({ record: 'client', documentId: FAMILY }), 2)
    expect(approval.status).toBe(404)
    const access = await handleAccess(reader(listWorld().client), request(), new URLSearchParams({ kind: 'file', id: FAMILY, record: 'client' }), caller)
    expect(access.status).toBe(404)
  })

  it("keeps its audit history from someone the recycle bin doesn't show it to", async () => {
    grants({ Documents: { read: 2, delete: 0 } })
    const { client, tables } = fake({
      rpc: (name) => (name === 'register_for' ? { data: [version] } : undefined),
      table: (table) => (table === 'files' ? { data: { archived_at: '2026-12-01T00:00:00Z' } } : table === 'audit_log' ? { data: [] } : undefined),
    })
    const ctx = { request: request(), serviceClient: client, callerId: ME, teams: caller, reader: { auditor: false, adminTeamIds: [], ownedEngagementIds: [] }, payload: {} }
    expect((await readItem(ctx, new URLSearchParams({ kind: 'file', id: FAMILY }))).status).toBe(404)
    expect(tables.some(([table]) => table === 'audit_log')).toBe(false)
  })
})

describe("a file's history naming where it was copied or moved", () => {
  const LOCKED = '55555555-5555-4555-8555-555555555555'
  const OPEN = '66666666-6666-4666-8666-666666666666'
  const live = [{ family_id: FAMILY, archived_at: null, uploaded_by: SOMEONE, file_uploaded_by: SOMEONE }]
  const events = [
    { id: 'e2', action: 'copied', actor: null, detail: `To ${placeRef('client', CLIENT)}, ${placeRef('folder', LOCKED)}`, created_at: '2026-12-02T00:00:00Z' },
    { id: 'e1', action: 'moved', actor: null, detail: 'From "Project Falcon" to "Tax 2026". Approval starts again.', created_at: '2026-12-01T00:00:00Z' },
  ]
  const world = () => fake({
    rpc: (name) =>
      name === 'register_for' ? { data: live }
      : name === 'clients_for' ? { data: [{ id: CLIENT, name: 'Meridian Bank' }] }
      : name === 'engagements_for' ? { data: [{ id: OPEN, name: 'Tax 2026' }] }
      : name === 'folders_for' ? { data: [] }
      : undefined,
    table: (table) => (table === 'document_events' ? { data: events } : undefined),
  })

  it("names only the places the reader sees, and the others as a place they can't see", async () => {
    grants({ Documents: { read: 2 } })
    const answer = await body(await handleHistory(
      { serviceClient: world().client, callerId: ME, own: false, uploader: null, reach: [], teamId: null } as never,
      request(),
      new URLSearchParams({ record: 'client', familyId: FAMILY }),
    ))
    expect(answer.status).toBe(200)
    expect(((answer as Record<string, unknown>).events as { detail: string }[]).map((e) => e.detail)).toEqual([
      `To "Meridian Bank", ${UNSEEN_PLACE}`,
      `From ${UNSEEN_PLACE} to "Tax 2026". Approval starts again.`,
    ])
  })
})
