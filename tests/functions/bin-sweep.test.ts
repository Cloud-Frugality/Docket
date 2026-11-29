import { describe, expect, it, vi } from 'vitest'
import { ORPHAN_AGE_HOURS, orphanCutoff, orphansByBucket, sweepOrphans } from '../../supabase/functions/_shared/bin-sweep.ts'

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
      { client_documents: ['c1/just-filed.pdf'] },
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
