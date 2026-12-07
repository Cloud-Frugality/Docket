import { describe, expect, it } from 'vitest'
import { existingFolderPaths, parseTemplateFolders, pickTemplate, templateRows } from '../../supabase/functions/_shared/folder-templates.ts'

describe('parseTemplateFolders', () => {
  it('keeps parents before children and adds a parent that was only implied', () => {
    expect(parseTemplateFolders(['Contracts/Signed', ' Correspondence ', '', 'Contracts/Drafts'])).toEqual({
      ok: true,
      folders: ['Contracts', 'Contracts/Signed', 'Correspondence', 'Contracts/Drafts'],
    })
  })

  it('joins the same folder typed in another case', () => {
    expect(parseTemplateFolders(['Contracts', 'contracts/Signed', 'CONTRACTS'])).toEqual({
      ok: true,
      folders: ['Contracts', 'Contracts/Signed'],
    })
  })

  it('refuses a bad name, a list that is not one, and folders too deep', () => {
    expect(parseTemplateFolders('Contracts').ok).toBe(false)
    expect(parseTemplateFolders(['Contracts//Signed']).ok).toBe(false)
    expect(parseTemplateFolders(['a/b/c/d/e/f']).ok).toBe(false)
    expect(parseTemplateFolders([])).toEqual({ ok: false, error: 'A template needs at least one folder.' })
    expect(parseTemplateFolders(['', '  ']).ok).toBe(false)
  })
})

describe('pickTemplate', () => {
  const any = { teamId: null, engagementTypeId: null, folders: ['Any'] }
  const byType = { teamId: null, engagementTypeId: 'type-1', folders: ['Type'] }
  const byTeam = { teamId: 'team-1', engagementTypeId: null, folders: ['Team'] }
  const both = { teamId: 'team-1', engagementTypeId: 'type-1', folders: ['Both'] }

  it('takes the closest: team and type, then team, then type, then any', () => {
    const target = { teamId: 'team-1', engagementTypeId: 'type-1' }
    expect(pickTemplate([any, byType, byTeam, both], target)).toBe(both)
    expect(pickTemplate([any, byType, byTeam], target)).toBe(byTeam)
    expect(pickTemplate([any, byType], target)).toBe(byType)
    expect(pickTemplate([any], target)).toBe(any)
  })

  it("never takes another team's or another type's", () => {
    expect(pickTemplate([byTeam, byType, both], { teamId: 'team-2', engagementTypeId: 'type-2' })).toBeNull()
  })
})

describe('templateRows', () => {
  it('points each folder at the row it sits inside', () => {
    let n = 0
    const rows = templateRows(['Contracts', 'Contracts/Signed', 'Notes'], () => `id-${++n}`)
    expect(rows).toEqual([
      { id: 'id-1', parentId: null, name: 'Contracts' },
      { id: 'id-2', parentId: 'id-1', name: 'Signed' },
      { id: 'id-3', parentId: null, name: 'Notes' },
    ])
  })
})

describe('applying a template to a record that has folders', () => {
  const existing = existingFolderPaths([
    { id: 'c', parentId: null, name: 'Contracts' },
    { id: 's', parentId: 'c', name: 'signed' },
  ])

  it('reads the folders it has as paths, without case', () => {
    expect([...existing]).toEqual([
      ['contracts', 'c'],
      ['contracts/signed', 's'],
    ])
  })

  it('makes only what is missing, hung from the folders already there', () => {
    let n = 0
    const rows = templateRows(['Contracts', 'Contracts/Signed', 'Contracts/Drafts', 'Notes'], () => `new-${++n}`, existing)
    expect(rows).toEqual([
      { id: 'new-1', parentId: 'c', name: 'Drafts' },
      { id: 'new-2', parentId: null, name: 'Notes' },
    ])
  })

  it('makes nothing when every folder is already there', () => {
    expect(templateRows(['Contracts', 'Contracts/Signed'], () => 'x', existing)).toEqual([])
  })
})
