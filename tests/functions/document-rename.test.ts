import { describe, expect, it } from 'vitest'
import { renameRefusal } from '../../supabase/functions/_shared/document-rename.ts'

describe('renameRefusal', () => {
  it('lets a file take a new name with the same ending', () => {
    expect(renameRefusal('Draft.docx', 'Final.docx')).toBeNull()
    expect(renameRefusal('Draft.docx', 'Final.DOCX')).toBeNull()
  })

  it('keeps the kind of file', () => {
    expect(renameRefusal('Draft.docx', 'Draft.pdf')).toMatch(/\.docx/)
    expect(renameRefusal('Draft.docx', 'Draft')).toMatch(/\.docx/)
  })

  it('refuses names Windows cannot hold', () => {
    expect(renameRefusal('a.pdf', 'a/b.pdf')).toMatch(/character/)
    expect(renameRefusal('a.pdf', 'a\\b.pdf')).toMatch(/character/)
    expect(renameRefusal('a.pdf', 'a.pdf.')).toMatch(/dot or a space/)
    expect(renameRefusal('a.pdf', '')).toMatch(/required/)
    expect(renameRefusal('a.pdf', ' .pdf')).toMatch(/required/)
  })
})
