import { describe, expect, it } from 'vitest'
import { parseSince, summariseChanges, type SyncLine } from '../../supabase/functions/_shared/sync-changes.ts'

const line = (id: number, kind: string, action: string, parent: string | null = 'p1'): SyncLine => ({ id, kind, action, parent_id: parent })

describe('summariseChanges', () => {
  it('names each parent once and the last line read', () => {
    expect(summariseChanges([line(11, 'file', 'created', 'folder-1'), line(12, 'file', 'changed', 'folder-1'), line(15, 'folder', 'renamed', 'eng-1'), line(16, 'client', 'created', 'team-1')], 10)).toEqual({
      latest: 16, full: false, parents: ['folder-1', 'eng-1', 'team-1'],
    })
  })

  it('is nothing new when there are no lines', () => {
    expect(summariseChanges([], 42)).toEqual({ latest: 42, full: false, parents: [] })
  })

  it('asks for everything when who sees what changed, or something moved', () => {
    for (const changed of [line(5, 'access', 'locked', null), line(5, 'share', 'changed', null), line(5, 'member', 'created', null), line(5, 'file', 'moved'), line(5, 'folder', 'locked'), line(5, 'file', 'changed', null)]) {
      expect(summariseChanges([line(4, 'file', 'created'), changed], 3)).toEqual({ latest: 5, full: true, parents: [] })
    }
  })

  it('asks for everything when there are too many lines to go through', () => {
    const lines = [line(1, 'file', 'created'), line(2, 'file', 'created'), line(3, 'file', 'created')]
    expect(summariseChanges(lines, 0, 2)).toEqual({ latest: 3, full: true, parents: [] })
    expect(summariseChanges(lines, 0, 3).full).toBe(false)
  })
})

describe('parseSince', () => {
  it("takes a line's id and nothing else", () => {
    expect(parseSince('0')).toBe(0)
    expect(parseSince('123456')).toBe(123456)
    expect(parseSince(null)).toBeNull()
    expect(parseSince('')).toBeNull()
    expect(parseSince('-1')).toBeNull()
    expect(parseSince('1e9')).toBeNull()
    expect(parseSince('12 or 1=1')).toBeNull()
  })
})
