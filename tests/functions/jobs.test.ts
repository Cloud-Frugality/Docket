import { beforeEach, describe, expect, it, vi } from 'vitest'

// The worker's code reaches the request helpers, which read Deno's environment
// as they load. There is no Deno here, so it gets an empty one first.
vi.hoisted(() => {
  ;(globalThis as Record<string, unknown>).Deno = { env: { get: () => undefined } }
})

import {
  addBatchResults,
  afterFailure,
  jobTitle,
  MAX_ATTEMPTS,
  MAX_KEPT_FAILURES,
  mayManageJob,
  MAX_WAITING_BATCHES,
  queueRefusal,
  toJob,
} from '../../supabase/functions/_shared/jobs.ts'
import { workJob, workQueue, type Job } from '../../supabase/functions/_shared/job-runs.ts'
import { forgetCallerContexts } from '../../supabase/functions/_shared/permissions.ts'
import { MAX_BATCH_ITEMS, parseBatch } from '../../supabase/functions/_shared/document-list.ts'
import { inspectionRefusal } from '../../supabase/functions/_shared/document-rules.ts'
import { BULK_ACTIONS, takeBulkToken } from '../../supabase/functions/_shared/rate-limit.ts'

describe('jobTitle', () => {
  it('says what a job is doing in a few words', () => {
    expect(jobTitle('delete_client', { name: 'Northwind Health' }, 4200)).toBe('Deleting "Northwind Health"')
    expect(jobTitle('delete_client', {}, 4200)).toBe('Deleting a client')
    expect(jobTitle('batch', { do: 'remove' }, 1200)).toBe('Removing 1,200 files')
    expect(jobTitle('batch', { do: 'dispose' }, 1)).toBe('Disposing of 1 file')
    expect(jobTitle('batch', { do: 'extend_retention' }, 300)).toBe('Extending retention on 300 files')
    expect(jobTitle('inspect_uploads', { name: 'Audit 2026' }, 40)).toBe('Checking 40 uploads to "Audit 2026"')
    expect(jobTitle('inspect_uploads', {}, 1)).toBe('Checking 1 upload')
  })
})

describe('toJob', () => {
  it('is the row as the app reads it, without its payload', () => {
    expect(toJob({
      id: 'j1', kind: 'batch', state: 'running', progress_done: 20, progress_total: 300, payload: { do: 'purge', items: [] },
      error: null, created_at: '2026-11-29T10:00:00Z', finished_at: null,
    })).toEqual({
      id: 'j1', kind: 'batch', state: 'running', progressDone: 20, progressTotal: 300, error: null,
      createdAt: '2026-11-29T10:00:00Z', finishedAt: null, title: 'Deleting 300 files',
    })
  })
})

describe('mayManageJob', () => {
  it('is for whoever started it and for global admins', () => {
    expect(mayManageJob('u1', 'u1', false)).toBe(true)
    expect(mayManageJob('u1', 'u2', false)).toBe(false)
    expect(mayManageJob('u1', 'u2', true)).toBe(true)
    expect(mayManageJob(null, 'u2', false)).toBe(false)
  })
})

describe('queueRefusal', () => {
  it('lets someone have only a few background batches waiting at once', () => {
    expect(queueRefusal(0)).toBeNull()
    expect(queueRefusal(MAX_WAITING_BATCHES - 1)).toBeNull()
    expect(queueRefusal(MAX_WAITING_BATCHES)).toContain('Wait for one to finish')
  })
})

describe('afterFailure', () => {
  it('queues the job again, and fails it on the third failure in a row, keeping the error', () => {
    expect(afterFailure(0, new Error('storage is down'))).toEqual({ attempts: 1, state: 'queued', error: 'storage is down' })
    expect(afterFailure(1, { message: 'again' })).toEqual({ attempts: 2, state: 'queued', error: 'again' })
    expect(afterFailure(MAX_ATTEMPTS - 1, 'and again')).toEqual({ attempts: 3, state: 'failed', error: 'and again' })
  })
})

describe('addBatchResults', () => {
  it('keeps a running count and the failures', () => {
    const first = addBatchResults({}, [{ documentId: 'a', ok: true }, { documentId: 'b', ok: false, error: 'On hold.' }])
    expect(first).toEqual({ done: 1, failed: 1, failures: [{ documentId: 'b', ok: false, error: 'On hold.' }] })
    expect(addBatchResults(first, [{ documentId: 'c', ok: true }])).toEqual({ done: 2, failed: 1, failures: first.failures })
  })

  it('keeps only so many failures to show, and still counts them all', () => {
    const many = Array.from({ length: MAX_KEPT_FAILURES + 5 }, (_, i) => ({ documentId: `d${i}`, ok: false as const, error: 'No.' }))
    const summary = addBatchResults({}, many)
    expect(summary.failed).toBe(MAX_KEPT_FAILURES + 5)
    expect(summary.failures).toHaveLength(MAX_KEPT_FAILURES)
  })
})

describe('parseBatch with a larger limit', () => {
  const items = (n: number) => Array.from({ length: n }, () => ({ record: 'client', documentId: '11111111-1111-4111-8111-111111111111' }))

  it('still refuses more than 200 unless told the job limit', () => {
    expect(parseBatch({ do: 'remove', items: items(MAX_BATCH_ITEMS + 1) })).toEqual({ ok: false, error: 'That is too many files at once. Send 200 or fewer.' })
    expect(parseBatch({ do: 'remove', items: items(MAX_BATCH_ITEMS + 1) }, 5000).ok).toBe(true)
    expect(parseBatch({ do: 'remove', items: items(5001) }, 5000)).toEqual({ ok: false, error: 'That is too many files at once. Send 5,000 or fewer.' })
  })
})

describe('inspectionRefusal', () => {
  it('lets a checked file through and says why another is not ready', () => {
    expect(inspectionRefusal('passed', null)).toBeNull()
    expect(inspectionRefusal(undefined, null)).toBeNull()
    expect(inspectionRefusal('pending', null)).toBe('This file is still being checked. Try again in a moment.')
    expect(inspectionRefusal('refused', 'It contains macros.')).toBe('This file was refused: It contains macros.')
    expect(inspectionRefusal('refused', null)).toBe('This file was refused.')
  })
})

describe('the bulk upload bucket', () => {
  it('is its own: a burst of 20, then 1 a second', async () => {
    const asked: unknown[] = []
    const client = { rpc: (name: string, args: unknown) => { asked.push([name, args]); return Promise.resolve({ data: true, error: null }) } }
    expect(await takeBulkToken(client, 'u1')).toBe(true)
    expect(asked).toEqual([['rate_limit_take', { p_key: 'bulk:u1', p_capacity: 20, p_refill_per_sec: 1 }]])
    expect(BULK_ACTIONS).toEqual(['register_documents', 'document_upload_urls'])
  })
})

// ---------------------------------------------------------------- the worker, on a stand-in database

type Call = [method: string, args: unknown[]]
type Answer = { data?: unknown; error?: unknown }

/**
 * A service client that answers each rpc and each table query from the two
 * functions given, whatever is chained on them, and notes what storage is
 * asked to remove.
 */
function fake(answers: { rpc: (name: string, args: Record<string, unknown>) => Answer; table: (table: string, calls: Call[]) => Answer }) {
  const removed: [string, string[]][] = []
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
  const client = {
    rpc: (name: string, args: Record<string, unknown> = {}) => chain(() => answers.rpc(name, args)),
    from: (table: string) => chain((calls) => answers.table(table, calls)),
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) => {
          removed.push([bucket, paths])
          return Promise.resolve({ data: [], error: null })
        },
      }),
    },
    auth: {},
  }
  return { client, removed }
}

/** What caller_context answers for someone with every grant, a global admin or not. */
const context = (globalAdmin: boolean) => ({
  active: true,
  globalAdmin,
  teams: [],
  levels: { Clients: { read: 2, write: 2, delete: 2 }, Documents: { read: 2, write: 2, delete: 2 } },
  organisation: {},
  access: { addedIds: [], sharedIds: [] },
})

const did = (calls: Call[], method: string) => calls.find(([m]) => m === method)?.[1]
const LATER = () => Date.now() + 60_000

describe('workJob: deleting a client', () => {
  const job = (over: Partial<Job> = {}): Job => ({
    id: 'j1', kind: 'delete_client', created_by: 'admin', payload: { clientId: 'c1', name: 'Northwind Health' },
    result: {}, progress_done: 0, attempts: 0, ...over,
  })

  /** A client with three stored versions, deleted in one chunk, on a database that notes what happens to it. */
  function world(options: { globalAdmin?: boolean; cancelAfter?: number; filesFail?: boolean } = {}) {
    const saves: Record<string, unknown>[] = []
    const state = { chunks: 0, clientDeleted: false, history: [] as unknown[] }
    const { client, removed } = fake({
      rpc: (name) => {
        if (name === 'caller_context') return { data: context(options.globalAdmin ?? true) }
        if (name === 'client_delete_check') return { data: { versions: 3, kept: 0, heldEngagements: 0 } }
        if (name === 'delete_client_files') {
          if (options.filesFail) return { error: { message: 'deadlock detected' } }
          state.chunks++
          return { data: state.chunks === 1 ? { 'client-documents': ['c1/a.pdf', 'c1/b.pdf'], 'engagement-documents': ['e1/c.pdf'] } : { 'client-documents': [], 'engagement-documents': [] } }
        }
        throw new Error(`unexpected rpc ${name}`)
      },
      table: (table, calls) => {
        if (table === 'clients' && did(calls, 'delete')) {
          state.clientDeleted = true
          return {}
        }
        if (table === 'clients') return { data: state.clientDeleted ? null : { name: 'Northwind Health', team_id: 't1', on_hold: false } }
        if (table === 'admin_events') {
          state.history.push(did(calls, 'insert')?.[0])
          return {}
        }
        if (table === 'jobs') {
          saves.push(did(calls, 'update')?.[0] as Record<string, unknown>)
          // Cancelled by its creator meanwhile: the save finds no running job.
          return { data: options.cancelAfter !== undefined && saves.length > options.cancelAfter ? [] : [{ id: 'j1' }] }
        }
        throw new Error(`unexpected table ${table}`)
      },
    })
    return { client, removed, saves, state }
  }

  beforeEach(() => forgetCallerContexts())

  it('deletes the files in chunks, then the client, saving its progress after each', async () => {
    const { client, removed, saves, state } = world()
    await workJob(client, job(), LATER())
    expect(removed).toEqual([['client-documents', ['c1/a.pdf', 'c1/b.pdf']], ['engagement-documents', ['e1/c.pdf']]])
    expect(saves).toHaveLength(2)
    expect(saves[0]).toMatchObject({ progress_done: 3, attempts: 0, error: null })
    expect(saves[0].state).toBeUndefined()
    expect(saves[1]).toMatchObject({ progress_done: 3, state: 'done', result: { files: 3 } })
    expect(saves[1].finished_at).toBeTruthy()
    expect(state.clientDeleted).toBe(true)
    expect(state.history).toEqual([expect.objectContaining({ actor: 'admin', action: 'client_deleted', target_id: 'c1' })])
  })

  it('stops at the next chunk once it is cancelled, and leaves the client', async () => {
    const { client, saves, state } = world({ cancelAfter: 0 })
    await workJob(client, job(), LATER())
    expect(saves).toHaveLength(1)
    expect(state.clientDeleted).toBe(false)
  })

  it('fails with the usual message when its creator may no longer delete clients', async () => {
    const { client, removed, saves, state } = world({ globalAdmin: false })
    await workJob(client, job(), LATER())
    expect(saves).toEqual([expect.objectContaining({ state: 'failed', error: 'Only a global admin can delete a client. Archive it instead.' })])
    expect(removed).toEqual([])
    expect(state.clientDeleted).toBe(false)
  })

  it('queues a failed chunk again, and fails the job on the third failure with the error kept', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = world({ filesFail: true })
    // Its turn is over until the next run, so a failure is tried again a minute later.
    expect(await workJob(first.client, job(), LATER())).toBe(false)
    expect(first.saves).toEqual([expect.objectContaining({ state: 'queued', attempts: 1, error: 'deadlock detected' })])
    const third = world({ filesFail: true })
    await workJob(third.client, job({ attempts: 2 }), LATER())
    expect(third.saves).toEqual([expect.objectContaining({ state: 'failed', attempts: 3, error: 'deadlock detected' })])
    expect(third.saves[0].finished_at).toBeTruthy()
    logged.mockRestore()
  })

  it('goes back in the queue when the run is out of time', async () => {
    const { client, saves, state } = world()
    // Only time stopped it, so the same run may take it up again.
    expect(await workJob(client, job(), Date.now() - 1)).toBe(true)
    expect(saves).toEqual([expect.objectContaining({ state: 'queued' })])
    expect(state.chunks).toBe(0)
  })

  it('counts a client already gone as done', async () => {
    const { client, saves, state } = world()
    state.clientDeleted = true
    await workJob(client, job({ progress_done: 3 }), LATER())
    expect(saves).toEqual([expect.objectContaining({ state: 'done', result: { files: 3 } })])
  })
})

describe('workQueue', () => {
  const job = (id: string): Job => ({ id, kind: 'delete_client', created_by: 'admin', payload: { clientId: 'c1' }, result: {}, progress_done: 0, attempts: 0 })

  /** claim_job hands out these jobs in turn, then none; each save to the jobs table is noted. */
  function world(claims: Job[], options: { filesFail?: boolean } = {}) {
    const saves: [string, Record<string, unknown>][] = []
    let claimed = 0
    const { client } = fake({
      rpc: (name) => {
        if (name === 'claim_job') return { data: claimed < claims.length ? [claims[claimed++]] : [] }
        if (name === 'caller_context') return { data: context(true) }
        if (name === 'client_delete_check') return { data: { versions: 3, kept: 0, heldEngagements: 0 } }
        if (name === 'delete_client_files') return options.filesFail ? { error: { message: 'deadlock detected' } } : { data: {} }
        throw new Error(`unexpected rpc ${name}`)
      },
      table: (table, calls) => {
        if (table === 'jobs') {
          saves.push([String(did(calls, 'eq')?.[1]), did(calls, 'update')?.[0] as Record<string, unknown>])
          return { data: [{ id: 'j' }] }
        }
        if (table === 'clients') return { data: { name: 'Northwind Health', team_id: 't1', on_hold: false } }
        throw new Error(`unexpected table ${table}`)
      },
    })
    return { client, saves, claims: () => claimed }
  }

  it('gives each waiting job a turn, and takes one up again when its time alone stopped it', async () => {
    const { client, claims } = world([job('a'), job('b'), job('a')])
    // A turn of no time at all: each goes straight back in the queue.
    expect(await workQueue(client as never, LATER(), 0)).toBe(2)
    expect(claims()).toBe(3)
  })

  it('puts back a job whose turn is over for this run, and stops there', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client, saves, claims } = world([job('a'), job('a'), job('b')], { filesFail: true })
    expect(await workQueue(client as never, LATER())).toBe(1)
    expect(claims()).toBe(2)
    expect(saves.at(-1)).toEqual(['a', { state: 'queued' }])
    logged.mockRestore()
  })
})

describe('workJob: a batch', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
  const job = (over: Partial<Job> = {}): Job => ({
    id: 'j2', kind: 'batch', created_by: 'u1',
    payload: { action: 'batch', do: 'submit', items: ids.map((documentId) => ({ record: 'client', documentId })) },
    result: {}, progress_done: 0, attempts: 0, ...over,
  })

  /** Twelve files the creator uploaded; the one in `approved` is already approved, so submitting it is refused. */
  function world(options: { documentsRead?: number; approved?: string } = {}) {
    const saves: Record<string, unknown>[] = []
    const submitted: unknown[] = []
    const history: unknown[] = []
    let asked = ''
    const { client } = fake({
      rpc: (name, args) => {
        if (name === 'caller_context') {
          const all = context(false)
          return { data: { ...all, levels: { ...all.levels, Documents: { read: options.documentsRead ?? 2, write: 2, delete: 2 } } } }
        }
        if (name === 'register_for') return { data: null }
        if (name === 'file_can_edit') return { data: true }
        // Sending for approval is one step in the database now.
        if (name === 'submit_document') {
          submitted.push(args.p_version)
          return { data: true }
        }
        throw new Error(`unexpected rpc ${name} ${JSON.stringify(args)}`)
      },
      table: (table, calls) => {
        if (table === 'document_approvals') return {}
        if (table === 'file_versions') {
          submitted.push(did(calls, 'eq')?.[1])
          return { data: [{ id: 'x' }] }
        }
        if (table === 'document_events') {
          history.push(did(calls, 'insert')?.[0])
          return {}
        }
        if (table === 'jobs') {
          saves.push(did(calls, 'update')?.[0] as Record<string, unknown>)
          return { data: [{ id: 'j2' }] }
        }
        throw new Error(`unexpected table ${table}`)
      },
    })
    // The register answers with the file the query named: its id is the second eq.
    const rpc = client.rpc
    client.rpc = (name: string, args: Record<string, unknown> = {}) => {
      if (name !== 'register_for') return rpc(name, args)
      const calls: Call[] = []
      const self: Record<string, unknown> = new Proxy({}, {
        get: (_, method: string) =>
          method === 'then'
            ? (resolve: (value: unknown) => void) => {
              asked = String(calls.filter(([m]) => m === 'eq')[1]?.[1][1])
              resolve({
                data: {
                  id: asked, record: 'client', family_id: `f-${asked}`, file_name: 'a.pdf', uploaded_by: 'u1', is_latest: true,
                  archived_at: null, approval_state: asked === options.approved ? 'approved' : 'none', inspection: 'passed',
                },
                error: null,
              })
            }
            : (...a: unknown[]) => {
              calls.push([method, a])
              return self
            },
      })
      return self
    }
    return { client, saves, submitted, history }
  }

  beforeEach(() => forgetCallerContexts())

  it('runs the single action on every file as its creator, ten to a chunk, and keeps what was refused', async () => {
    const { client, saves, submitted, history } = world({ approved: ids[3] })
    await workJob(client, job(), LATER())
    expect(saves).toHaveLength(2)
    expect(saves[0]).toMatchObject({ progress_done: 10, result: { done: 9, failed: 1 } })
    expect(saves[1]).toMatchObject({ progress_done: 12, state: 'done', result: { done: 11, failed: 1 } })
    expect((saves[1].result as { failures: unknown[] }).failures).toEqual([
      { documentId: ids[3], ok: false, error: 'This file is already approved. Upload a new version to change it.' },
    ])
    expect(submitted).toHaveLength(11)
    expect(history).toHaveLength(11)
    expect(history[0]).toMatchObject({ action: 'submitted', actor: 'u1' })
  })

  it('carries on from where the last run stopped', async () => {
    const { client, saves, submitted } = world()
    await workJob(client, job({ progress_done: 10, result: { done: 10, failed: 0, failures: [] } }), LATER())
    expect(saves).toEqual([expect.objectContaining({ progress_done: 12, state: 'done', result: { done: 12, failed: 0, failures: [] } })])
    expect(submitted).toHaveLength(2)
  })

  it('refuses every file with the usual message when its creator has lost Documents', async () => {
    const { client, saves, submitted } = world({ documentsRead: 0 })
    await workJob(client, job(), LATER())
    expect(submitted).toEqual([])
    expect(saves[1]).toMatchObject({ state: 'done', result: { done: 0, failed: 12 } })
    expect((saves[1].result as { failures: { error: string }[] }).failures[0].error).toBe("You don't have permission to view Documents.")
  })
})

describe('workJob: the check of a bulk upload that is given up on', () => {
  const ids = ['v0', 'v1', 'v2', 'v3']
  const inspect = (over: Record<string, unknown> = {}) => ({
    id: 'j1', kind: 'inspect_uploads', created_by: 'u1', payload: { versionIds: ids }, progress_done: 1, progress_total: 4, attempts: 2, result: {}, ...over,
  })

  it('refuses every file it had not reached, so none is left still being checked', async () => {
    const saves: Record<string, unknown>[] = []
    const refused: unknown[] = []
    const history: unknown[] = []
    const { client, removed } = fake({
      rpc: (name) => { throw new Error(`unexpected rpc ${name}`) },
      table: (table, calls) => {
        // The organisation can't be read, three times in a row: nothing to do with any one file.
        if (table === 'organisations') return { error: { message: 'database is down' } }
        if (table === 'file_versions' && did(calls, 'update')) {
          refused.push(did(calls, 'eq')?.[1])
          expect(did(calls, 'update')?.[0]).toMatchObject({ inspection: 'refused' })
          return {}
        }
        // v1 was checked by an earlier run; v2 and v3 still wait.
        if (table === 'file_versions') {
          return { data: [{ id: 'v2', file_id: 'f2', file_name: 'b.pdf', storage_path: 'c1/b.pdf', files: { engagement_id: null } },
            { id: 'v3', file_id: 'f3', file_name: 'c.pdf', storage_path: 'e1/c.pdf', files: { engagement_id: 'e1' } }] }
        }
        if (table === 'document_events') {
          history.push(did(calls, 'insert')?.[0])
          return {}
        }
        if (table === 'jobs') {
          saves.push(did(calls, 'update')?.[0] as Record<string, unknown>)
          return { data: [{ id: 'j1' }] }
        }
        throw new Error(`unexpected table ${table}`)
      },
    })
    // deno-lint-ignore no-explicit-any
    await workJob(client as any, inspect() as any, LATER())
    expect(saves).toEqual([expect.objectContaining({ state: 'failed' })])
    expect(refused).toEqual(['v2', 'v3'])
    expect(removed).toEqual([['client-documents', ['c1/b.pdf']], ['engagement-documents', ['e1/c.pdf']]])
    expect(history).toHaveLength(2)
  })
})
