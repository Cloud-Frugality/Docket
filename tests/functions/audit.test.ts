import { describe, expect, it, vi } from 'vitest'

// The guard builds a response with the request helpers, which read Deno's environment as they load.
vi.hoisted(() => {
  ;(globalThis as Record<string, unknown>).Deno = { env: { get: () => undefined } }
})

import { ADMIN_EVENTS } from '../../supabase/functions/_shared/admin-events.ts'
import { DOCUMENT_EVENTS } from '../../supabase/functions/_shared/document-events.ts'
import { fileEntry, logDocumentEvent } from '../../supabase/functions/_shared/document-events-log.ts'
import {
  AUDIT_ONLY_ACTIONS,
  cutText,
  detailText,
  failedOf,
  MAX_AUDIT_DETAIL,
  QUIET_SECONDS,
  quietSeconds,
  quoted,
  writeAudit,
} from '../../supabase/functions/_shared/audit.ts'
import { audited, NOT_RECORDED } from '../../supabase/functions/_shared/audit-guard.ts'

/** A database that takes audit lines, or refuses them. */
function log(refuse: (action: string) => boolean = () => false) {
  const written: Record<string, unknown>[] = []
  const inserted: unknown[] = []
  return {
    written,
    inserted,
    client: {
      rpc: (fn: string, args: Record<string, unknown>) => {
        if (fn !== 'write_audit') throw new Error(fn)
        if (refuse(String(args.p_action))) return Promise.resolve({ error: { message: 'no' } })
        written.push(args)
        return Promise.resolve({ error: null })
      },
      from: () => ({ insert: (row: unknown) => (inserted.push(row), Promise.resolve({ error: null })) }),
    },
  }
}
const request = new Request('http://localhost/audit', { method: 'POST' })
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {})

describe('the vocabulary', () => {
  const all = [...DOCUMENT_EVENTS, ...ADMIN_EVENTS, ...AUDIT_ONLY_ACTIONS]

  it('names each action once across the file history, the admin history and the audit log', () => {
    expect(new Set(all).size).toBe(all.length)
  })

  it('keeps every name short, lower case and free of _failed, which marks an action that did not happen', () => {
    for (const name of all) {
      expect(name).toMatch(/^[a-z][a-z0-9_]{0,52}$/)
      expect(name.endsWith('_failed')).toBe(false)
    }
    expect(failedOf('card_deleted')).toBe('card_deleted_failed')
  })

  it('has every card and board action the board function writes', () => {
    expect(AUDIT_ONLY_ACTIONS).toEqual(expect.arrayContaining([
      'viewed', 'card_viewed', 'card_created', 'card_edited', 'card_moved', 'card_moved_board', 'card_assigned', 'card_checklist_changed', 'card_commented',
      'card_comment_deleted', 'card_comment_edited', 'card_comment_resolved', 'card_comment_reopened', 'card_file_attached', 'card_file_detached', 'card_deleted', 'card_archived', 'card_restored', 'board_created', 'board_updated',
      'board_archived', 'board_restored',
      'board_columns_saved', 'board_labels_saved', 'board_fields_saved', 'board_access_set', 'board_deleted',
      'audit_viewed', 'audit_exported', 'auditors_set', 'project_owners_set',
    ]))
  })
})

describe('quietSeconds', () => {
  it('leaves five minutes between two lines for looking at the same thing', () => {
    expect(QUIET_SECONDS).toBe(300)
    for (const action of ['viewed', 'opened', 'card_viewed']) expect(quietSeconds(action)).toBe(300)
  })

  it('never leaves out a change, a delete or a read of the log', () => {
    for (const action of ['card_edited', 'deleted', 'access_changed', 'audit_viewed', 'audit_exported']) expect(quietSeconds(action)).toBe(0)
  })
})

describe('detailText', () => {
  it('turns the admin history detail into one short line', () => {
    expect(detailText({ name: 'Acme', files: 3, people: ['a', 'b'] })).toBe('name: Acme; files: 3; people: ["a","b"]')
  })

  it('leaves out what is empty, and is null with nothing to say', () => {
    expect(detailText({ name: null, note: '' })).toBeNull()
    expect(detailText(null)).toBeNull()
    expect(detailText(undefined)).toBeNull()
  })

  it('is cut to what the log keeps', () => {
    expect(detailText({ note: 'x'.repeat(2000) })).toHaveLength(MAX_AUDIT_DETAIL)
  })

  it('quotes names', () => {
    expect(quoted(['a.pdf', 'b.docx'])).toBe('"a.pdf", "b.docx"')
  })
})

describe('cutText', () => {
  const emoji = '\u{1F600}'

  it('never leaves half of a character at the cut, which Postgres would refuse', () => {
    const text = 'a'.repeat(499) + emoji + 'b'
    expect(cutText(text, 500)).toBe('a'.repeat(499))
    expect(cutText('a'.repeat(498) + emoji + 'b', 500)).toBe('a'.repeat(498) + emoji)
  })

  it('leaves short text alone and mends a lone half already in it', () => {
    expect(cutText('Approved ' + emoji, 500)).toBe('Approved ' + emoji)
    expect(cutText('x\uD83Dy\uDE00', 500)).toBe('x\uFFFDy\uFFFD')
  })

  it('is what writeAudit sends', async () => {
    const { client, written } = log()
    await writeAudit(client, { actor: 'u1', action: 'card_moved', kind: 'card', targetName: 'n'.repeat(299) + emoji, detail: 'd'.repeat(499) + emoji })
    expect(written[0].p_name).toBe('n'.repeat(299))
    expect(written[0].p_detail).toBe('d'.repeat(499))
  })
})

describe('writeAudit', () => {
  it('sends the line with where it was, and how long looking stays quiet', async () => {
    const { client, written } = log()
    expect(await writeAudit(client, { actor: 'u1', action: 'card_viewed', kind: 'card', targetId: 'c1', targetName: 'Draft the letter', teamId: 't1', boardId: 'b1' })).toBe(true)
    expect(written[0]).toEqual({
      p_actor: 'u1', p_action: 'card_viewed', p_kind: 'card', p_target: 'c1', p_name: 'Draft the letter', p_detail: null,
      p_team: 't1', p_client: null, p_engagement: null, p_board: 'b1', p_quiet_seconds: 300,
    })
  })

  it('is false, and throws nothing, when the line is refused or the database is down', async () => {
    const logged = quiet()
    expect(await writeAudit(log(() => true).client, { actor: 'u1', action: 'card_moved', kind: 'card' })).toBe(false)
    expect(await writeAudit({ rpc: () => { throw new Error('down') } }, { actor: 'u1', action: 'card_moved', kind: 'card' })).toBe(false)
    logged.mockRestore()
  })
})

describe('logDocumentEvent', () => {
  const file = { record: 'client', id: 'v1', family_id: 'f1', file_name: 'Letter.docx' }

  it('writes the history line and the same line in the audit log, against the file', async () => {
    const { client, written, inserted } = log()
    await logDocumentEvent(client as never, file, 'renamed', 'u1', 'From Old.docx')
    expect(inserted).toHaveLength(1)
    expect(written[0]).toMatchObject({ p_action: 'renamed', p_kind: 'file', p_target: 'f1', p_name: 'Letter.docx', p_detail: 'From Old.docx', p_quiet_seconds: 0 })
  })

  it('leaves the audit log alone when the caller wrote the line before acting', async () => {
    const { client, written, inserted } = log()
    await logDocumentEvent(client as never, file, 'deleted', 'u1', null, true)
    expect(inserted).toHaveLength(1)
    expect(written).toHaveLength(0)
  })

  it('still writes the history when the audit log refuses', async () => {
    const logged = quiet()
    const { client, inserted } = log(() => true)
    await logDocumentEvent(client as never, file, 'opened', 'u1')
    expect(inserted).toHaveLength(1)
    logged.mockRestore()
  })

  it('makes a viewed line for the audit log alone', () => {
    expect(fileEntry(file, 'viewed', 'u1')).toEqual({ actor: 'u1', action: 'viewed', kind: 'file', targetId: 'f1', targetName: 'Letter.docx', detail: null })
  })
})

describe('audited', () => {
  const entry = { actor: 'u1', action: 'card_deleted' as const, kind: 'card', targetId: 'c1', targetName: 'Draft the letter' }

  it('writes the line, then acts', async () => {
    const { client, written } = log()
    const order: string[] = []
    const refused = await audited(client, request, entry, () => {
      order.push(`acted after ${written.length} line`)
      return Promise.resolve(null)
    })
    expect(refused).toBeNull()
    expect(order).toEqual(['acted after 1 line'])
    expect(written.map((w) => w.p_action)).toEqual(['card_deleted'])
  })

  it('refuses the action, and never runs it, when the line cannot be written', async () => {
    const logged = quiet()
    const act = vi.fn(() => Promise.resolve(null))
    const refused = await audited(log(() => true).client, request, entry, act)
    expect(act).not.toHaveBeenCalled()
    expect(refused?.status).toBe(500)
    expect(await refused?.json()).toEqual({ error: NOT_RECORDED })
    logged.mockRestore()
  })

  it('adds a second line saying so when the action then fails, and hands back its failure', async () => {
    const { client, written } = log()
    const failure = new Response(JSON.stringify({ error: 'The card has gone.' }), { status: 409 })
    const refused = await audited(client, request, entry, () => Promise.resolve(failure))
    expect(refused).toBe(failure)
    expect(written.map((w) => w.p_action)).toEqual(['card_deleted', 'card_deleted_failed'])
    expect(written[1]).toMatchObject({ p_target: 'c1', p_detail: 'It was not done: The card has gone.' })
    // The failure can still be read by whoever sends it on.
    expect(await refused?.json()).toEqual({ error: 'The card has gone.' })
  })

  it('adds the second line when the action throws, and lets the throw through', async () => {
    const { client, written } = log()
    await expect(audited(client, request, entry, () => Promise.reject(new Error('down')))).rejects.toThrow('down')
    expect(written.map((w) => w.p_action)).toEqual(['card_deleted', 'card_deleted_failed'])
  })
})
