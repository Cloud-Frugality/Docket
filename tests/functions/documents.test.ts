import { describe, expect, it } from 'vitest'
// The REAL server module: _shared/documents.ts has no imports, so there is no
// pinned copy to drift (same arrangement as validation.ts).
import {
  ALLOWED_DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  documentStoragePath,
  safeFileName,
  validateDocument,
} from '../../supabase/functions/_shared/documents.ts'

const PDF = 'application/pdf'

describe('safeFileName', () => {
  it('keeps an ordinary name intact', () => {
    expect(safeFileName('Contract_v2.pdf')).toBe('Contract_v2.pdf')
  })

  it('takes the last segment, so a path cannot escape the engagement folder', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd')
    expect(safeFileName('C:\\Users\\me\\po.pdf')).toBe('po.pdf')
  })

  it('never returns something that traverses or hides', () => {
    expect(safeFileName('..')).toBe('document')
    expect(safeFileName('...')).toBe('document')
    expect(safeFileName('.env')).toBe('env')
  })

  it('replaces separators, spaces and non-ASCII rather than dropping them', () => {
    expect(safeFileName('purchase order 2026.pdf')).toBe('purchase-order-2026.pdf')
    expect(safeFileName('contrat_signé.pdf')).toBe('contrat_sign-.pdf')
  })

  it('never yields an empty key', () => {
    expect(safeFileName('')).toBe('document')
    expect(safeFileName('///')).toBe('document')
  })

  it('bounds the length', () => {
    expect(safeFileName(`${'a'.repeat(400)}.pdf`).length).toBeLessThanOrEqual(120)
  })
})

describe('documentStoragePath', () => {
  it('folders per engagement, with the unique part before the name', () => {
    expect(documentStoragePath('eng-1', 'abc', 'Contract.pdf')).toBe('eng-1/abc-Contract.pdf')
  })

  it('cannot be walked out of by a crafted name', () => {
    const path = documentStoragePath('eng-1', 'abc', '../../secrets.pdf')
    expect(path).toBe('eng-1/abc-secrets.pdf')
    expect(path.startsWith('eng-1/')).toBe(true)
    expect(path).not.toContain('..')
  })
})

describe('validateDocument', () => {
  const ok = { fileName: 'Contract.pdf', contentType: PDF, sizeBytes: 1024 }

  it('accepts a plain document', () => {
    expect(validateDocument(ok)).toBeNull()
  })

  it('accepts every type on the allowlist', () => {
    for (const contentType of ALLOWED_DOCUMENT_TYPES) {
      expect(validateDocument({ ...ok, contentType })).toBeNull()
    }
  })

  it('refuses a type that is not on it', () => {
    expect(validateDocument({ ...ok, contentType: 'application/x-msdownload' })).toMatch(/not supported/)
    expect(validateDocument({ ...ok, contentType: 'text/html' })).toMatch(/not supported/)
  })

  it('is documents only: no loose text, CSV or images', () => {
    for (const contentType of ['text/plain', 'text/csv', 'image/png', 'image/jpeg']) {
      expect(validateDocument({ ...ok, contentType })).toMatch(/not supported/)
    }
  })

  it('names what IS allowed, so the refusal is actionable', () => {
    expect(validateDocument({ ...ok, contentType: 'image/png' })).toMatch(/PDF, Word or Excel/)
  })

  it('refuses an empty or missing name', () => {
    expect(validateDocument({ ...ok, fileName: '' })).toMatch(/file name is required/)
    expect(validateDocument({ ...ok, fileName: '   ' })).toMatch(/file name is required/)
  })

  it('refuses an empty file and one over the cap', () => {
    expect(validateDocument({ ...ok, sizeBytes: 0 })).toMatch(/empty/)
    expect(validateDocument({ ...ok, sizeBytes: MAX_DOCUMENT_BYTES + 1 })).toMatch(/limit/)
    expect(validateDocument({ ...ok, sizeBytes: MAX_DOCUMENT_BYTES })).toBeNull()
  })
})
