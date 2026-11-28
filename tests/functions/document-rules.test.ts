import { describe, expect, it } from 'vitest'
import {
  fileNameClash,
  FEATURE_REQUEST_DOCUMENT_TYPES,
  MAX_DOCUMENT_NOTE,
  OWN_REMOVE_WINDOW_HOURS,
  parseDocumentMetadata,
  removalRefusal,
  SAME_FILE_NAME,
} from '../../supabase/functions/_shared/document-rules'

// The server file is import-free, so these exercise the real rules the
// functions run.

// What two records might allow: a client's or engagement's categories, and a
// feature request's own list.
const PAPER = { types: ['Contract', 'RFP'], binding: ['Contract'] }
const NOTES = { types: [...FEATURE_REQUEST_DOCUMENT_TYPES], binding: [] }

describe('parseDocumentMetadata', () => {
  it('accepts a contract with its reference and window', () => {
    const result = parseDocumentMetadata(PAPER, {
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
        custom: {},
      },
    })
  })

  it('refuses a type its record does not allow', () => {
    expect(parseDocumentMetadata(NOTES, { documentType: 'Contract', status: 'Final' }).ok).toBe(false)
  })

  it('drops the reference and dates from a type that is not binding', () => {
    const result = parseDocumentMetadata(NOTES, {
      documentType: 'Specification',
      status: 'Final',
      reference: 'X',
      effectiveFrom: '2026-01-01',
    })
    expect(result.ok && result.value).toMatchObject({ reference: null, effectiveFrom: null, effectiveTo: null })
  })

  it('refuses a window that ends before it starts, and a bad date', () => {
    const base = { documentType: 'Contract', status: 'Final' }
    expect(parseDocumentMetadata(PAPER, { ...base, effectiveFrom: '2026-05-01', effectiveTo: '2026-04-01' }).ok).toBe(false)
    expect(parseDocumentMetadata(PAPER, { ...base, effectiveFrom: '2026-02-30' }).ok).toBe(false)
  })

  it('refuses an unknown status and an over-long note', () => {
    expect(parseDocumentMetadata(PAPER, { documentType: 'RFP', status: 'Approved' }).ok).toBe(false)
    expect(
      parseDocumentMetadata(PAPER, { documentType: 'RFP', status: 'Final', note: 'x'.repeat(MAX_DOCUMENT_NOTE + 1) }).ok,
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

describe('fileNameClash', () => {
  const files = [
    { familyId: 'a', fileName: 'Contract.pdf', version: 1 },
    { familyId: 'a', fileName: 'Contract v2.pdf', version: 2 },
    { familyId: 'b', fileName: 'Notes.docx', version: 1 },
  ]

  it('finds a name already used here, ignoring case', () => {
    expect(fileNameClash(files, 'notes.DOCX', null)).toBe(true)
    expect(fileNameClash(files, 'Report.pdf', null)).toBe(false)
  })

  it('goes by each family\'s latest version', () => {
    expect(fileNameClash(files, 'Contract v2.pdf', null)).toBe(true)
    expect(fileNameClash(files, 'Contract.pdf', null)).toBe(false)
  })

  it('lets a file keep its own name', () => {
    expect(fileNameClash(files, 'Contract v2.pdf', 'a')).toBe(false)
    expect(fileNameClash(files, 'Notes.docx', 'a')).toBe(true)
  })

  it('says so plainly', () => {
    expect(SAME_FILE_NAME).toBe('That name is already taken here. Choose another.')
  })
})
