import { describe, expect, it } from 'vitest'
import {
  BINDING_DOCUMENT_TYPES,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_NOTE,
  MAX_DOCUMENT_REFERENCE,
  OWN_REMOVE_WINDOW_HOURS,
  parseDocumentMetadata,
  removalRefusal,
} from '../../supabase/functions/_shared/document-rules'
import * as client from '@/lib/document-types'

// The server file is import-free, so these exercise the real rules the
// functions run.

describe('document vocabularies stay in step with the client copy', () => {
  it('has the same type lists per record', () => {
    expect(client.DOCUMENT_TYPES).toEqual(DOCUMENT_TYPES)
  })
  it('has the same binding types, statuses and caps', () => {
    expect(client.BINDING_DOCUMENT_TYPES).toEqual(BINDING_DOCUMENT_TYPES)
    expect(client.DOCUMENT_STATUSES).toEqual(DOCUMENT_STATUSES)
    expect(client.MAX_DOCUMENT_NOTE).toBe(MAX_DOCUMENT_NOTE)
    expect(client.MAX_DOCUMENT_REFERENCE).toBe(MAX_DOCUMENT_REFERENCE)
  })
  it('offers Other on every record, and every binding type is offered somewhere', () => {
    for (const types of Object.values(DOCUMENT_TYPES)) expect(types).toContain('Other')
    const offered = new Set(Object.values(DOCUMENT_TYPES).flat())
    for (const type of BINDING_DOCUMENT_TYPES) expect(offered.has(type)).toBe(true)
  })
})

describe('parseDocumentMetadata', () => {
  it('accepts a contract with its reference and window', () => {
    const result = parseDocumentMetadata('engagement', {
      documentType: 'Contract',
      status: 'Signed',
      reference: ' PO-123 ',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
      note: '',
    })
    expect(result).toEqual({
      ok: true,
      value: {
        documentType: 'Contract',
        status: 'Signed',
        reference: 'PO-123',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        note: null,
      },
    })
  })

  it("refuses a type from another record's list", () => {
    expect(parseDocumentMetadata('feature_request', { documentType: 'Contract', status: 'Final' }).ok).toBe(false)
  })

  it('drops the reference and dates from a type that is not binding', () => {
    const result = parseDocumentMetadata('feature_request', {
      documentType: 'Specification',
      status: 'Final',
      reference: 'X',
      effectiveFrom: '2026-01-01',
    })
    expect(result.ok && result.value).toMatchObject({ reference: null, effectiveFrom: null, effectiveTo: null })
  })

  it('refuses a window that ends before it starts, and a bad date', () => {
    const base = { documentType: 'Contract', status: 'Final' }
    expect(parseDocumentMetadata('client', { ...base, effectiveFrom: '2026-05-01', effectiveTo: '2026-04-01' }).ok).toBe(false)
    expect(parseDocumentMetadata('client', { ...base, effectiveFrom: '2026-02-30' }).ok).toBe(false)
  })

  it('refuses an unknown status and an over-long note', () => {
    expect(parseDocumentMetadata('engagement', { documentType: 'RFP', status: 'Approved' }).ok).toBe(false)
    expect(
      parseDocumentMetadata('engagement', { documentType: 'RFP', status: 'Final', note: 'x'.repeat(MAX_DOCUMENT_NOTE + 1) }).ok,
    ).toBe(false)
  })
})

describe('removalRefusal', () => {
  const now = new Date('2026-10-26T12:00:00Z')
  const base = {
    status: 'Final',
    uploadedBy: 'me',
    callerId: 'me',
    createdAt: '2026-10-26T10:00:00Z',
    now,
    deleteLevel: 0,
  }
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()

  it('never removes a signed file, whoever asks', () => {
    expect(removalRefusal({ ...base, status: 'Signed', deleteLevel: 2 })).not.toBeNull()
  })

  it('lets the uploader remove their own file inside the window', () => {
    expect(removalRefusal(base)).toBeNull()
  })

  it('refuses the uploader past the window, unless it is still a Draft', () => {
    const old = { ...base, createdAt: hoursAgo(OWN_REMOVE_WINDOW_HOURS + 1) }
    expect(removalRefusal(old)).not.toBeNull()
    expect(removalRefusal({ ...old, status: 'Draft' })).toBeNull()
  })

  it("refuses someone else's file without the Documents delete grant", () => {
    expect(removalRefusal({ ...base, callerId: 'someone' })).not.toBeNull()
  })

  it('lets Documents delete at All remove any unsigned file, and at Own only their own', () => {
    const someoneElses = { ...base, callerId: 'manager', createdAt: hoursAgo(1000) }
    expect(removalRefusal({ ...someoneElses, deleteLevel: 2 })).toBeNull()
    expect(removalRefusal({ ...someoneElses, deleteLevel: 1 })).not.toBeNull()
    expect(removalRefusal({ ...base, createdAt: hoursAgo(1000), deleteLevel: 1 })).toBeNull()
  })
})
