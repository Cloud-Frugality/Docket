import { describe, expect, it } from 'vitest'
import { foldersUnder, MAX_ZIP_FILES, zipPaths, zipRefusal } from '../../src/lib/document-zip'

const FOLDERS = [
  { id: 'contracts', parentId: null, name: 'Contracts' },
  { id: 'signed', parentId: 'contracts', name: 'Signed' },
  { id: 'notes', parentId: null, name: 'Notes' },
]
const file = (id: string, fileName: string, folderId: string | null, record: 'client' | 'engagement' = 'engagement') => ({
  id,
  record,
  recordName: record === 'client' ? 'Acme' : 'Audit 2026',
  clientName: 'Acme',
  folderId,
  fileName,
})
const paths = (files: ReturnType<typeof file>[], options: { strip?: number; flat?: boolean } = {}) =>
  zipPaths(files, FOLDERS, { ownFilesLabel: 'Client Documents', ...options }).map((p) => p.path)

describe('zipPaths', () => {
  it('files each one under its client, record and folders', () => {
    expect(paths([file('a', 'msa.pdf', 'signed'), file('b', 'kyc.pdf', null, 'client')])).toEqual([
      'Acme/Audit 2026/Contracts/Signed/msa.pdf',
      'Acme/Client Documents/kyc.pdf',
    ])
  })

  it('drops the leading levels a narrower zip does not need', () => {
    expect(paths([file('a', 'msa.pdf', 'signed'), file('b', 'plan.docx', null)], { strip: 2 })).toEqual(['Contracts/Signed/msa.pdf', 'plan.docx'])
  })

  it('puts every file at the top when flat', () => {
    expect(paths([file('a', 'msa.pdf', 'signed')], { flat: true })).toEqual(['msa.pdf'])
  })

  it('numbers files that would share a path, whatever the case', () => {
    expect(paths([file('a', 'msa.pdf', null), file('b', 'MSA.pdf', null), file('c', 'msa.pdf', null)], { flat: true })).toEqual([
      'msa.pdf',
      'MSA (2).pdf',
      'msa (3).pdf',
    ])
  })

  it('swaps characters a file system refuses', () => {
    expect(paths([file('a', 'Q1/Q2: draft?.pdf', null)], { flat: true })).toEqual(['Q1_Q2_ draft_.pdf'])
  })
})

describe('foldersUnder', () => {
  it('takes in the folder and everything inside it', () => {
    expect([...foldersUnder(FOLDERS, 'contracts')].sort()).toEqual(['contracts', 'signed'])
    expect([...foldersUnder(FOLDERS, 'notes')]).toEqual(['notes'])
  })
})

describe('zipRefusal', () => {
  it('takes a set that fits', () => {
    expect(zipRefusal([{ sizeBytes: 10 }, { sizeBytes: 20 }])).toBeNull()
  })

  it('refuses nothing, too many, or too much', () => {
    expect(zipRefusal([])).not.toBeNull()
    expect(zipRefusal(Array.from({ length: MAX_ZIP_FILES + 1 }, () => ({ sizeBytes: 1 })))).toContain(String(MAX_ZIP_FILES))
    expect(zipRefusal([{ sizeBytes: 2 * 1024 * 1024 * 1024 }])).toContain('1GB')
  })
})
