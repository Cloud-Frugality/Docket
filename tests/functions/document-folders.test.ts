import { describe, expect, it } from 'vitest'
import { folderDeleteRefusal, folderFilesMoveRefusal, folderFilesRefusal, folderMoveRefusal, folderTreeRefusal, MAX_FOLDER_DELETE_VERSIONS, MAX_FOLDER_NAME, parseFolderName } from '../../supabase/functions/_shared/document-folders.ts'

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

describe('folderTreeRefusal', () => {
  const open = { seen: true, canEdit: true }

  it('lets a folder go when every folder under it could go alone', () => {
    expect(folderTreeRefusal([])).toBeNull()
    expect(folderTreeRefusal([open, open])).toBeNull()
  })

  it('keeps a folder with one under it restricted against the caller, without naming it', () => {
    const refusal = folderTreeRefusal([open, { seen: false, canEdit: false }])
    expect(refusal).toContain('hidden from you')
  })

  it('keeps a folder with one under it the caller can only view', () => {
    expect(folderTreeRefusal([open, { seen: true, canEdit: false }])).toContain("can't make changes")
  })
})

describe('folderDeleteRefusal', () => {
  const off = false
  const on = true

  it('lets an empty folder go', () => {
    expect(folderDeleteRefusal({ folders: 0, files: 0, versions: 0 }, off)).toBeNull()
  })

  it('keeps a folder with live files under it while the setting is off', () => {
    expect(folderDeleteRefusal({ folders: 0, files: 2, versions: 3 }, off)).toBe('Move or delete the files in this folder first.')
    expect(folderDeleteRefusal({ folders: 4, files: 1, versions: 1 }, off)).not.toBeNull()
  })

  it('lets a folder go with its empty folders, whatever the setting', () => {
    expect(folderDeleteRefusal({ folders: 5, files: 0, versions: 0 }, off)).toBeNull()
    expect(folderDeleteRefusal({ folders: 5, files: 0, versions: 0 }, on)).toBeNull()
  })

  it('never counts files in the recycle bin', () => {
    // They are not in files or versions: only what still has a live version is counted.
    expect(folderDeleteRefusal({ folders: 0, files: 0, versions: 0 }, off)).toBeNull()
  })

  it('lets a folder with files and folders in it go while the setting is on', () => {
    expect(folderDeleteRefusal({ folders: 3, files: 12, versions: 20 }, on)).toBeNull()
    expect(folderDeleteRefusal({ folders: 0, files: 1, versions: MAX_FOLDER_DELETE_VERSIONS }, on)).toBeNull()
  })

  it('refuses more versions than one request sends to the bin', () => {
    expect(folderDeleteRefusal({ folders: 0, files: 400, versions: MAX_FOLDER_DELETE_VERSIONS + 1 }, on)).toMatch(/more than 500/)
  })
})

describe('folderFilesRefusal', () => {
  it('is null when every file can go', () => {
    expect(folderFilesRefusal([])).toBeNull()
  })

  it('says how many files are stuck and the first reason', () => {
    expect(folderFilesRefusal(['A signed document cannot be removed. Upload a new version instead.']))
      .toBe("1 file in this folder can't go to the recycle bin, so nothing was deleted. A signed document cannot be removed. Upload a new version instead.")
    const said = folderFilesRefusal(['This file is on hold.', 'Someone is editing this file.', 'This file is on hold.'])
    expect(said).toMatch(/^3 files in this folder can't/)
    expect(said).toContain('This file is on hold.')
    expect(said).not.toContain('Someone is editing')
  })
})

describe('folderFilesMoveRefusal', () => {
  it('is null when every file can go, else says how many and the first reason', () => {
    expect(folderFilesMoveRefusal([])).toBeNull()
    expect(folderFilesMoveRefusal(['This file is on hold, so it stays where it is filed.', 'x']))
      .toBe("2 files in this folder can't move, so nothing was moved. This file is on hold, so it stays where it is filed.")
  })
})

describe('folderMoveRefusal', () => {
  const folder = { id: 'f1', record: 'client', recordId: 'c1' }

  it('lets a folder move onto its record or under another of its folders', () => {
    expect(folderMoveRefusal(folder, null)).toBeNull()
    expect(folderMoveRefusal(folder, { record: 'client', recordId: 'c1', path: ['c1', 'f2'] })).toBeNull()
  })

  it('keeps a folder on its own client or engagement', () => {
    expect(folderMoveRefusal(folder, { record: 'client', recordId: 'c2', path: ['c2', 'f9'] })).toMatch(/own client/)
    expect(folderMoveRefusal(folder, { record: 'engagement', recordId: 'c1', path: ['c1', 'e1', 'f9'] })).toMatch(/own client/)
  })

  it('never puts a folder inside itself', () => {
    expect(folderMoveRefusal(folder, { record: 'client', recordId: 'c1', path: ['c1', 'f1'] })).toMatch(/inside itself/)
    expect(folderMoveRefusal(folder, { record: 'client', recordId: 'c1', path: ['c1', 'f1', 'f3'] })).toMatch(/inside itself/)
  })
})
