import { describe, expect, it } from 'vitest'
import {
  accessPeople,
  deniedFolderIds,
  fileShared,
  fileVisible,
  foldersWithin,
  SEES_EVERYTHING,
  shareSummary,
  type DocumentAccess,
} from '../../supabase/functions/_shared/document-access.ts'

// Contracts (restricted) > Signed > 2026, beside Notes (open) > Private (restricted).
const FOLDERS = [
  { id: 'contracts', parentId: null, restricted: true },
  { id: 'signed', parentId: 'contracts', restricted: false },
  { id: '2026', parentId: 'signed', restricted: false },
  { id: 'notes', parentId: null, restricted: false },
  { id: 'private', parentId: 'notes', restricted: true },
]

describe('deniedFolderIds', () => {
  it('shuts a caller out of a restricted folder and everything beneath it', () => {
    expect([...deniedFolderIds(FOLDERS, new Set())].sort()).toEqual(['2026', 'contracts', 'private', 'signed'])
  })

  it('opens a restricted folder, and what is inside, to someone named for it', () => {
    expect([...deniedFolderIds(FOLDERS, new Set(['contracts']))]).toEqual(['private'])
  })

  it('still needs the outer folder when only an inner one is granted', () => {
    const nested = [
      { id: 'outer', parentId: null, restricted: true },
      { id: 'inner', parentId: 'outer', restricted: true },
    ]
    expect([...deniedFolderIds(nested, new Set(['inner']))].sort()).toEqual(['inner', 'outer'])
    expect(deniedFolderIds(nested, new Set(['inner', 'outer'])).size).toBe(0)
  })

  it('denies nothing when nothing is restricted', () => {
    expect(deniedFolderIds(FOLDERS.map((f) => ({ ...f, restricted: false })), new Set()).size).toBe(0)
  })

  it('shuts a loop of folders rather than hang on it', () => {
    const loop = [
      { id: 'a', parentId: 'b', restricted: false },
      { id: 'b', parentId: 'a', restricted: false },
    ]
    expect(deniedFolderIds(loop, new Set()).size).toBe(2)
  })
})

describe('fileVisible', () => {
  const access: DocumentAccess = {
    all: false,
    deniedFolders: new Set(['contracts']),
    grantedFamilies: new Set(['mine']),
    sharedFamilies: new Set(),
    sharedFolders: new Set(),
  }

  it('shows an open file outside any denied folder', () => {
    expect(fileVisible({ folderId: null, restricted: false, familyId: 'x' }, access)).toBe(true)
    expect(fileVisible({ folderId: 'notes', restricted: false, familyId: 'x' }, access)).toBe(true)
  })

  it('hides anything in a denied folder, even a file the caller is named for', () => {
    expect(fileVisible({ folderId: 'contracts', restricted: false, familyId: 'x' }, access)).toBe(false)
    expect(fileVisible({ folderId: 'contracts', restricted: true, familyId: 'mine' }, access)).toBe(false)
  })

  it('hides a restricted file unless the caller is named for it', () => {
    expect(fileVisible({ folderId: null, restricted: true, familyId: 'x' }, access)).toBe(false)
    expect(fileVisible({ folderId: null, restricted: true, familyId: 'mine' }, access)).toBe(true)
  })

  it('shows a global admin everything', () => {
    expect(fileVisible({ folderId: 'contracts', restricted: true, familyId: 'x' }, SEES_EVERYTHING)).toBe(true)
  })
})

describe('foldersWithin', () => {
  it('takes in every folder beneath the ones named', () => {
    expect([...foldersWithin(FOLDERS, new Set(['contracts']))].sort()).toEqual(['2026', 'contracts', 'signed'])
  })

  it('is empty when no folder is named', () => {
    expect(foldersWithin(FOLDERS, new Set()).size).toBe(0)
  })

  it('does not hang on a loop of folders', () => {
    const loop = [
      { id: 'a', parentId: 'b' },
      { id: 'b', parentId: 'a' },
    ]
    expect([...foldersWithin(loop, new Set(['a']))].sort()).toEqual(['a', 'b'])
  })
})

describe('fileShared', () => {
  const access: DocumentAccess = {
    all: false,
    deniedFolders: new Set(),
    grantedFamilies: new Set(),
    sharedFamilies: new Set(['theirs']),
    sharedFolders: new Set(['signed']),
  }

  it('counts a file shared itself, or through its folder', () => {
    expect(fileShared({ folderId: null, familyId: 'theirs' }, access)).toBe(true)
    expect(fileShared({ folderId: 'signed', familyId: 'x' }, access)).toBe(true)
  })

  it('leaves out everything else', () => {
    expect(fileShared({ folderId: null, familyId: 'x' }, access)).toBe(false)
    expect(fileShared({ folderId: 'notes', familyId: 'x' }, access)).toBe(false)
  })

  it('does not open a restricted file: that still needs the caller named', () => {
    expect(fileVisible({ folderId: null, restricted: true, familyId: 'theirs' }, access)).toBe(false)
  })
})

describe('shareSummary', () => {
  it('says who it is shared with', () => {
    expect(shareSummary(1, 0)).toBe('Shared with 1 person')
    expect(shareSummary(2, 1)).toBe('Shared with 2 people and 1 team')
    expect(shareSummary(0, 3)).toBe('Shared with 3 teams')
  })

  it('says when sharing is removed', () => {
    expect(shareSummary(0, 0)).toBe('Sharing removed')
  })
})

describe('accessPeople', () => {
  it('keeps whoever restricts it on the list, so they are not locked out', () => {
    expect(accessPeople(['ann'], 'me', false).sort()).toEqual(['ann', 'me'])
    expect(accessPeople(['me', 'ann'], 'me', false).sort()).toEqual(['ann', 'me'])
  })

  it('does not add a global admin, who sees everything anyway', () => {
    expect(accessPeople(['ann'], 'me', true)).toEqual(['ann'])
  })
})
