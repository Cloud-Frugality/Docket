import { describe, expect, it } from 'vitest'
import { folderDeleteRefusal, MAX_FOLDER_NAME, parseFolderName } from '../../supabase/functions/_shared/document-folders.ts'

describe('parseFolderName', () => {
  it('trims and collapses spaces', () => {
    expect(parseFolderName('  Agreements   and Contracts ')).toEqual({ ok: true, name: 'Agreements and Contracts' })
  })

  it('refuses an empty name, or one that is only punctuation', () => {
    expect(parseFolderName('   ').ok).toBe(false)
    expect(parseFolderName(undefined).ok).toBe(false)
    expect(parseFolderName('...').ok).toBe(false)
  })

  it('refuses a name that reads as a path', () => {
    expect(parseFolderName('2026/Contracts').ok).toBe(false)
    expect(parseFolderName('2026\\Contracts').ok).toBe(false)
  })

  it('holds the name to its limit', () => {
    expect(parseFolderName('a'.repeat(MAX_FOLDER_NAME)).ok).toBe(true)
    expect(parseFolderName('a'.repeat(MAX_FOLDER_NAME + 1)).ok).toBe(false)
  })
})

describe('folderDeleteRefusal', () => {
  it('lets an empty folder go', () => {
    expect(folderDeleteRefusal({ folders: 0, files: 0 })).toBeNull()
  })

  it('keeps a folder that holds anything', () => {
    expect(folderDeleteRefusal({ folders: 1, files: 0 })).not.toBeNull()
    expect(folderDeleteRefusal({ folders: 0, files: 2 })).not.toBeNull()
  })
})
