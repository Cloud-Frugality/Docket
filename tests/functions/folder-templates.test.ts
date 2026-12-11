import { describe, expect, it } from 'vitest'
import { existingFolderPaths, parseTemplateFolders, pickTemplate, templateRows } from '../../supabase/functions/_shared/folder-templates.ts'
import { engagementsTaking, missingFolderRows } from '../../supabase/functions/_shared/folder-template-everywhere.ts'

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

describe('giving a template to the records already there', () => {
  const any = { id: 'any', teamId: null, engagementTypeId: null, folders: ['Any'] }
  const byTeam = { id: 'team', teamId: 'team-1', engagementTypeId: null, folders: ['Team'] }
  const both = { id: 'both', teamId: 'team-1', engagementTypeId: 'type-1', folders: ['Both'] }
  const engagements = [
    { id: 'a', teamId: 'team-1', engagementTypeId: 'type-1' },
    { id: 'b', teamId: 'team-1', engagementTypeId: 'type-2' },
    { id: 'c', teamId: 'team-2', engagementTypeId: 'type-1' },
    { id: 'd', teamId: 'team-1', engagementTypeId: null },
  ]

  it('covers only the engagements it is the closest template for', () => {
    const all = [any, byTeam, both]
    expect(engagementsTaking(both, all, engagements).map((e) => e.id)).toEqual(['a'])
    expect(engagementsTaking(byTeam, all, engagements).map((e) => e.id)).toEqual(['b', 'd'])
    expect(engagementsTaking(any, all, engagements).map((e) => e.id)).toEqual(['c'])
    expect(engagementsTaking(any, [any], engagements)).toHaveLength(4)
  })

  it('makes each record only what it is missing', () => {
    let n = 0
    const rows = missingFolderRows(
      ['Contracts', 'Contracts/Signed', 'Notes'],
      ['r1', 'r2', 'r3'],
      [
        { recordId: 'r1', id: 'c1', parentId: null, name: 'contracts' },
        { recordId: 'r3', id: 'c3', parentId: null, name: 'Contracts' },
        { recordId: 'r3', id: 's3', parentId: 'c3', name: 'Signed' },
        { recordId: 'r3', id: 'n3', parentId: null, name: 'Notes' },
        // Another record's folders never count.
        { recordId: 'r9', id: 'n9', parentId: null, name: 'Notes' },
      ],
      () => `new-${++n}`,
    )
    expect(rows).toEqual([
      { recordId: 'r1', id: 'new-1', parentId: 'c1', name: 'Signed' },
      { recordId: 'r1', id: 'new-2', parentId: null, name: 'Notes' },
      { recordId: 'r2', id: 'new-3', parentId: null, name: 'Contracts' },
      { recordId: 'r2', id: 'new-4', parentId: 'new-3', name: 'Signed' },
      { recordId: 'r2', id: 'new-5', parentId: null, name: 'Notes' },
    ])
  })

  it('makes nothing for no records', () => {
    expect(missingFolderRows(['Contracts'], [], [], () => 'x')).toEqual([])
  })
})
