import { describe, expect, it } from 'vitest'
// The REAL server module: _shared/documents.ts touches no database, so there
// is no pinned copy to drift (same arrangement as validation.ts).
import { documentStoragePath, safeFileName, validateDocument } from '../../supabase/functions/_shared/documents.ts'
import { DEFAULT_UPLOAD_MAX_MB } from '../../supabase/functions/_shared/upload-rules.ts'

const PDF = 'application/pdf'
const MAX_DOCUMENT_BYTES = DEFAULT_UPLOAD_MAX_MB * 1024 * 1024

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

  it('keeps a name with two dots in a row out of a path register would refuse', () => {
    expect(safeFileName('Contract Acme Inc..pdf')).toBe('Contract-Acme-Inc.pdf')
    expect(documentStoragePath('eng-1', 'abc', 'a...b..pdf')).not.toContain('..')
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

  it('accepts every kind allowed by default', () => {
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    expect(validateDocument({ ...ok, fileName: 'Scope.docx', contentType: DOCX })).toBeNull()
    expect(validateDocument({ ...ok, fileName: 'Rates.XLS', contentType: 'application/vnd.ms-excel' })).toBeNull()
  })

  it('follows what the organisation allows, in kind and in size', () => {
    const rules = { types: ['pdf', 'image', 'drawio'], maxMb: 5 }
    expect(validateDocument({ ...ok, fileName: 'site.png', contentType: 'image/png' }, rules)).toBeNull()
    expect(validateDocument({ ...ok, fileName: 'network.drawio', contentType: 'application/vnd.jgraph.mxfile' }, rules)).toBeNull()
    expect(validateDocument({ ...ok, fileName: 'scope.doc', contentType: 'application/msword' }, rules)).toMatch(/PDF, Draw.io or Images/)
    expect(validateDocument({ ...ok, sizeBytes: 5 * 1024 * 1024 + 1 }, rules)).toMatch(/5MB limit/)
    expect(validateDocument({ ...ok, sizeBytes: 5 * 1024 * 1024 }, rules)).toBeNull()
  })

  it('reads the kind from the name, so a file cannot pass as another kind', () => {
    // A program called a PDF, and a PDF name carrying another content type.
    expect(validateDocument({ ...ok, fileName: 'setup.exe', contentType: PDF })).toMatch(/not supported/)
    expect(validateDocument({ ...ok, contentType: 'application/x-msdownload' })).toMatch(/not supported/)
    expect(validateDocument({ ...ok, fileName: 'page.html', contentType: 'text/html' })).toMatch(/not supported/)
    expect(validateDocument({ ...ok, fileName: 'Contract', contentType: PDF })).toMatch(/not supported/)
  })

  it('is documents only until more is allowed: no loose text, CSV or images', () => {
    for (const [fileName, contentType] of [['a.txt', 'text/plain'], ['a.csv', 'text/csv'], ['a.png', 'image/png'], ['a.jpg', 'image/jpeg']]) {
      expect(validateDocument({ ...ok, fileName, contentType })).toMatch(/not supported/)
    }
  })

  it('names what IS allowed, so the refusal is actionable', () => {
    expect(validateDocument({ ...ok, fileName: 'a.png', contentType: 'image/png' })).toMatch(/PDF, Word or Excel/)
  })

  it('refuses a name that is a path, or has a character Windows cannot save', () => {
    for (const fileName of ['..\\..\\x.pdf', '../x.pdf', 'C:\\Users\\x.pdf', 'a:b.pdf', 'a?.pdf', 'a\u0007.pdf']) {
      expect(validateDocument({ ...ok, fileName })).toMatch(/cannot be used/)
    }
    expect(validateDocument({ ...ok, fileName: 'Scope (v2) & notes.pdf' })).toBeNull()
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
