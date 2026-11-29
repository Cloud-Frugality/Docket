import { describe, expect, it, vi } from 'vitest'
import { ADMIN_EVENTS, changedKeys, logAdminEvent } from '../../supabase/functions/_shared/admin-events.ts'

describe('ADMIN_EVENTS', () => {
  it('names each action once', () => {
    expect(new Set(ADMIN_EVENTS).size).toBe(ADMIN_EVENTS.length)
  })
})

describe('changedKeys', () => {
  it('keeps only what differs, as from and to', () => {
    expect(changedKeys({ name: 'Acme', lock: false, days: 30 }, { name: 'Acme', lock: true, days: 30 })).toEqual({
      lock: { from: false, to: true },
    })
  })

  it('compares lists and objects by what they hold', () => {
    expect(changedKeys({ types: ['pdf', 'docx'] }, { types: ['pdf', 'docx'] })).toEqual({})
    expect(changedKeys({ types: ['pdf'] }, { types: ['pdf', 'docx'] })).toEqual({
      types: { from: ['pdf'], to: ['pdf', 'docx'] },
    })
  })

  it('reads a key only one side has as null on the other', () => {
    expect(changedKeys({ a: 'member' }, { b: 'team_admin' })).toEqual({
      a: { from: 'member', to: null },
      b: { from: null, to: 'team_admin' },
    })
    expect(changedKeys({ a: null }, {})).toEqual({})
  })
})

describe('logAdminEvent', () => {
  const event = { actor: 'u1', action: 'client_deleted' as const, targetKind: 'client', targetId: 'c1', teamId: 't1', detail: { name: 'Acme', files: 3 } }

  it('writes one line with the columns the table has', async () => {
    const inserted: unknown[] = []
    const client = {
      from: (table: string) => ({
        insert: (row: unknown) => {
          inserted.push([table, row])
          return Promise.resolve({ error: null })
        },
      }),
    }
    await logAdminEvent(client, event)
    expect(inserted).toEqual([
      ['admin_events', { actor: 'u1', action: 'client_deleted', target_kind: 'client', target_id: 'c1', team_id: 't1', detail: { name: 'Acme', files: 3 } }],
    ])
  })

  it('leaves what it was not given empty', async () => {
    const inserted: Record<string, unknown>[] = []
    const client = { from: () => ({ insert: (row: Record<string, unknown>) => (inserted.push(row), Promise.resolve({ error: null })) }) }
    await logAdminEvent(client, { actor: 'u1', action: 'person_disabled', targetKind: 'person' })
    expect(inserted[0]).toMatchObject({ target_id: null, team_id: null, detail: null })
  })

  it('never fails the action: a refused insert, or a throw, is only logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const refusing = { from: () => ({ insert: () => Promise.resolve({ error: { message: 'boom' } }) }) }
    const throwing = { from: () => { throw new Error('down') } }
    await expect(logAdminEvent(refusing, event)).resolves.toBeUndefined()
    await expect(logAdminEvent(throwing, event)).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalledTimes(2)
    logged.mockRestore()
  })
})
