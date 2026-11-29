import { describe, expect, it, vi } from 'vitest'
import { ORPHAN_AGE_HOURS, orphanCutoff, orphansByBucket, sweepBin, sweepCheckouts, sweepOrphans, trimHistory } from '../../supabase/functions/_shared/bin-sweep.ts'

describe('orphanCutoff', () => {
  it('is a day before now', () => {
    expect(ORPHAN_AGE_HOURS).toBe(24)
    expect(orphanCutoff(new Date('2026-11-29T01:15:00.000Z'))).toBe('2026-11-28T01:15:00.000Z')
  })
})

describe('orphansByBucket', () => {
  it('groups what no row names by its bucket', () => {
    const picked = orphansByBucket(
      [
        { bucket: 'client-documents', path: 'c1/a-one.pdf' },
        { bucket: 'engagement-documents', path: 'e1/b-two.pdf' },
        { bucket: 'client-documents', path: 'c1/c-three.pdf' },
      ],
      new Set(),
    )
    expect([...picked]).toEqual([
      ['client-documents', ['c1/a-one.pdf', 'c1/c-three.pdf']],
      ['engagement-documents', ['e1/b-two.pdf']],
    ])
  })

  it('never takes a path a row has, whichever table it is in', () => {
    const picked = orphansByBucket(
      [
        { bucket: 'client-documents', path: 'c1/kept.pdf' },
        // Mid-move: the object has crossed, its row has not yet.
        { bucket: 'engagement-documents', path: 'c1/moving.pdf' },
        { bucket: 'feature-request-documents', path: 'f1/gone.png' },
      ],
      new Set(['c1/kept.pdf', 'c1/moving.pdf']),
    )
    expect([...picked]).toEqual([['feature-request-documents', ['f1/gone.png']]])
  })

  it('touches only the upload buckets', () => {
    expect(orphansByBucket([{ bucket: 'word-templates', path: 'x/y.docx' }, { bucket: 'client-documents', path: '' }], new Set()).size).toBe(0)
  })
})

describe('sweepOrphans', () => {
  /** A service client over what storage lists as unfiled and what the tables hold. */
  function stub(candidates: { bucket_id: string; name: string }[], rows: Record<string, string[]>, failRpc = false) {
    const removed: [string, string[]][] = []
    const client = {
      rpc: () => Promise.resolve(failRpc ? { data: null, error: { message: 'boom' } } : { data: candidates, error: null }),
      from: (table: string) => ({
        select: () => ({
          in: (_column: string, paths: string[]) =>
            Promise.resolve({ data: (rows[table] ?? []).filter((p) => paths.includes(p)).map((p) => ({ storage_path: p })), error: null }),
        }),
      }),
      storage: {
        from: (bucket: string) => ({
          remove: (paths: string[]) => {
            removed.push([bucket, paths])
            return Promise.resolve({ data: paths.map((name) => ({ name })), error: null })
          },
        }),
      },
      auth: {},
    }
    return { client, removed }
  }

  it('removes what no row names and counts it', async () => {
    const { client, removed } = stub(
      [
        { bucket_id: 'client-documents', name: 'c1/orphan.pdf' },
        { bucket_id: 'engagement-documents', name: 'e1/orphan.pdf' },
      ],
      {},
    )
    expect(await sweepOrphans(client, new Date())).toBe(2)
    expect(removed).toEqual([
      ['client-documents', ['c1/orphan.pdf']],
      ['engagement-documents', ['e1/orphan.pdf']],
    ])
  })

  it('keeps an object a row took between the listing and the removal', async () => {
    const { client, removed } = stub(
      [
        { bucket_id: 'client-documents', name: 'c1/orphan.pdf' },
        { bucket_id: 'client-documents', name: 'c1/just-filed.pdf' },
      ],
      { file_versions: ['c1/just-filed.pdf'] },
    )
    expect(await sweepOrphans(client, new Date())).toBe(1)
    expect(removed).toEqual([['client-documents', ['c1/orphan.pdf']]])
  })

  it('removes nothing when the listing fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client, removed } = stub([{ bucket_id: 'client-documents', name: 'c1/orphan.pdf' }], {}, true)
    expect(await sweepOrphans(client, new Date())).toBe(0)
    expect(removed).toEqual([])
    logged.mockRestore()
  })
})

describe('sweepBin', () => {
  /** A service client whose sweep_bin answers with `rows` and that notes what storage is asked to remove. */
  function stub(rows: { bucket: string; storage_path: string }[] | null, error: unknown = null) {
    const asked: unknown[][] = []
    const removed: [string, string[]][] = []
    const client = {
      rpc: (name: string, args: unknown) => {
        asked.push([name, args])
        return Promise.resolve({ data: rows, error })
      },
      from: () => ({}),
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
    return { client, asked, removed }
  }

  it('asks the database for one batch and removes what it deleted from each bucket', async () => {
    const { client, asked, removed } = stub([
      { bucket: 'client-documents', storage_path: 'c1/a.pdf' },
      { bucket: 'engagement-documents', storage_path: 'e1/b.pdf' },
      { bucket: 'client-documents', storage_path: 'c1/c.pdf' },
    ])
    expect(await sweepBin(client)).toBe(3)
    expect(asked).toEqual([['sweep_bin', { p_limit: 500 }]])
    expect(removed).toEqual([['client-documents', ['c1/a.pdf', 'c1/c.pdf']], ['engagement-documents', ['e1/b.pdf']]])
  })

  it('counts none when nothing is due, and touches no storage', async () => {
    const { client, removed } = stub([])
    expect(await sweepBin(client)).toBe(0)
    expect(removed).toEqual([])
  })

  it('counts a failure as none', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client, removed } = stub(null, { message: 'down' })
    expect(await sweepBin(client)).toBe(0)
    expect(removed).toEqual([])
    logged.mockRestore()
  })
})

describe('trimHistory', () => {
  it('reports how many of each kind went', async () => {
    const client = { rpc: () => Promise.resolve({ data: { opened: 12, syncLog: 3, rateLimits: 1 }, error: null }), from: () => ({}), storage: {}, auth: {} }
    expect(await trimHistory(client)).toEqual({ opened: 12, syncLog: 3, rateLimits: 1 })
  })

  it('counts a failure as none', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = { rpc: () => Promise.resolve({ data: null, error: { message: 'down' } }), from: () => ({}), storage: {}, auth: {} }
    expect(await trimHistory(client)).toEqual({ opened: 0, syncLog: 0, rateLimits: 0 })
    logged.mockRestore()
  })
})

describe('sweepCheckouts', () => {
  it('deletes check-outs older than eight hours and counts them', async () => {
    const asked: unknown[][] = []
    const client = {
      from: (table: string) => ({
        delete: () => ({
          lt: (column: string, cutoff: string) => ({
            select: () => {
              asked.push([table, column, cutoff])
              return Promise.resolve({ data: [{ family_id: 'f1' }, { family_id: 'f2' }], error: null })
            },
          }),
        }),
      }),
    }
    expect(await sweepCheckouts(client as never, new Date('2026-11-29T12:00:00.000Z'))).toBe(2)
    expect(asked).toEqual([['document_checkouts', 'at', '2026-11-29T04:00:00.000Z']])
  })

  it('counts none when the delete fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = { from: () => ({ delete: () => ({ lt: () => ({ select: () => Promise.resolve({ data: null, error: { message: 'boom' } }) }) }) }) }
    expect(await sweepCheckouts(client as never, new Date())).toBe(0)
    logged.mockRestore()
  })
})
