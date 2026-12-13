import { describe, expect, it } from 'vitest'
import { accessCounts, checkAddedText, checkChangeText, commentDeletedText, editedParts, listChange, listChangeText, roleChanges, roleChangeText } from '../../supabase/functions/_shared/board-audit.ts'

describe('editedParts', () => {
  const stored = { title: 'Draft the letter', description: 'For the client', dueDate: '2026-12-20', labelIds: ['a', 'b'], custom: { ref: 'A1', owner: '' }, status: 'not_started', priority: 'medium' }

  it('names only what really changed: the app sends the whole card on every save', () => {
    expect(editedParts(stored, { title: 'Draft the letter', description: 'For the client', dueDate: '2026-12-20', labelIds: ['b', 'a'], custom: { owner: '', ref: 'A1' } })).toEqual([])
    expect(editedParts(stored, {})).toEqual([])
  })

  it('says what a title was', () => {
    expect(editedParts(stored, { title: 'Send the letter' })).toEqual(['title (was "Draft the letter")'])
  })

  it('names each part that changed, a cleared due date and an answer taken away included', () => {
    expect(editedParts(stored, { description: '', dueDate: null, labelIds: ['a'], custom: { ref: 'A1' } })).toEqual(['description', 'due date', 'labels'])
    expect(editedParts(stored, { custom: { ref: 'A2' } })).toEqual(['fields'])
    expect(editedParts(stored, { custom: {} })).toEqual(['fields'])
  })

  it('says what a status and a priority were, and nothing when they are sent unchanged', () => {
    expect(editedParts(stored, { status: 'blocked' })).toEqual(['status (was not_started)'])
    expect(editedParts(stored, { priority: 'urgent' })).toEqual(['priority (was medium)'])
    expect(editedParts(stored, { status: 'completed', priority: 'low' })).toEqual(['status (was not_started)', 'priority (was medium)'])
    expect(editedParts(stored, { status: 'not_started', priority: 'medium' })).toEqual([])
  })
})

describe('listChange', () => {
  it('finds who was added and who was removed', () => {
    expect(listChange(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] })
    expect(listChange(['a'], ['a'])).toEqual({ added: [], removed: [] })
  })

  it('says it in words, by name, or nothing when nothing changed', () => {
    const names: Record<string, string> = { a: 'Zane', b: 'Thandi', c: 'Asha' }
    const nameOf = (id: string) => names[id] ?? 'Unknown'
    expect(listChangeText({ added: ['a', 'c'], removed: ['b'] }, nameOf)).toBe('Added: Asha, Zane. Removed: Thandi.')
    expect(listChangeText({ added: [], removed: ['x'] }, nameOf)).toBe('Removed: Unknown.')
    expect(listChangeText({ added: [], removed: [] }, nameOf)).toBeNull()
  })

  it('finds whose role changed among the people who stay, and says it by name', () => {
    const names: Record<string, string> = { a: 'Zane', b: 'Thandi', c: 'Asha' }
    const nameOf = (id: string) => names[id] ?? 'Unknown'
    const before = { a: 'responsible', b: 'informed' }
    // c is new to the card, which is an addition, and b is sent as it was.
    const changed = roleChanges(before, { a: 'accountable', b: 'informed', c: 'consulted' })
    expect(changed).toEqual({ a: 'accountable' })
    expect(roleChangeText(changed, nameOf)).toBe('Role changed: Zane to accountable.')
    expect(roleChangeText(roleChanges(before, { a: 'informed', b: 'responsible' }), nameOf)).toBe('Role changed: Thandi to responsible, Zane to informed.')
    // The older assigneeIds sends no roles, so nobody's changes.
    expect(roleChanges(before, {})).toEqual({})
    expect(roleChangeText({}, nameOf)).toBeNull()
  })
})

describe('checkChangeText', () => {
  const item = { text: 'Call the client', done: false }

  it('says a tick, an untick and a new wording', () => {
    expect(checkChangeText(item, { done: true })).toBe('Ticked "Call the client"')
    expect(checkChangeText({ ...item, done: true }, { done: false })).toBe('Unticked "Call the client"')
    expect(checkChangeText(item, { text: 'Email the client' })).toBe('Renamed "Call the client" to "Email the client"')
    expect(checkChangeText(item, { text: 'Email the client', done: true })).toBe('Renamed "Call the client" to "Email the client". Ticked "Email the client"')
  })

  it('is nothing when what was sent is what it already had', () => {
    expect(checkChangeText(item, { text: 'Call the client', done: false })).toBeNull()
    expect(checkChangeText(item, { assigneeId: null, dueDate: null })).toBeNull()
    expect(checkChangeText({ ...item, assigneeId: 'a', dueDate: '2026-12-20' }, { assigneeId: 'a', dueDate: '2026-12-20' }, 'Ana')).toBeNull()
  })

  it('says who an item was given to and when it is due', () => {
    expect(checkChangeText(item, { assigneeId: 'a' }, 'Ana Dlamini')).toBe('"Call the client": assigned to Ana Dlamini')
    expect(checkChangeText(item, { dueDate: '2026-12-20' })).toBe('"Call the client": due 2026-12-20')
    expect(checkChangeText(item, { assigneeId: 'a', dueDate: '2026-12-20' }, 'Ana Dlamini')).toBe('"Call the client": assigned to Ana Dlamini, due 2026-12-20')
    expect(checkChangeText({ ...item, assigneeId: 'a' }, { assigneeId: 'b' }, 'Ben')).toBe('"Call the client": assigned to Ben')
    expect(checkChangeText(item, { assigneeId: 'a' })).toBe('"Call the client": assigned to Unknown')
  })

  it('says when either is taken away', () => {
    const set = { ...item, assigneeId: 'a', dueDate: '2026-12-20' }
    expect(checkChangeText(set, { assigneeId: null })).toBe('"Call the client": no longer assigned')
    expect(checkChangeText(set, { dueDate: null })).toBe('"Call the client": no due date')
    expect(checkChangeText(set, { assigneeId: null, dueDate: null })).toBe('"Call the client": no longer assigned, no due date')
    expect(checkChangeText(set, { dueDate: '2026-12-21' })).toBe('"Call the client": due 2026-12-21')
  })

  it('puts them after a tick and a new wording, under the new wording', () => {
    expect(checkChangeText(item, { text: 'Email the client', done: true, dueDate: '2026-12-20' }))
      .toBe('Renamed "Call the client" to "Email the client". Ticked "Email the client". "Email the client": due 2026-12-20')
  })

  it('says a new item, and who it is for and when it is due if it says', () => {
    expect(checkAddedText('Book the room', null, null)).toBe('Added "Book the room"')
    expect(checkAddedText('Book the room', 'Ana Dlamini', null)).toBe('Added "Book the room": assigned to Ana Dlamini')
    expect(checkAddedText('Book the room', null, '2026-12-20')).toBe('Added "Book the room": due 2026-12-20')
    expect(checkAddedText('Book the room', 'Ana Dlamini', '2026-12-20')).toBe('Added "Book the room": assigned to Ana Dlamini, due 2026-12-20')
  })
})

describe('commentDeletedText', () => {
  it('says whose comment went, and how many replies with it', () => {
    expect(commentDeletedText(true, 0)).toBe('Their own comment')
    expect(commentDeletedText(false, 0)).toBe("Someone else's comment")
    expect(commentDeletedText(true, 1)).toBe('Their own comment, with 1 reply')
    expect(commentDeletedText(true, 2)).toBe('Their own comment, with 2 replies')
    expect(commentDeletedText(false, 3)).toBe("Someone else's comment, with 3 replies")
  })
})

describe('accessCounts', () => {
  it('counts who a board names, and how many may change it', () => {
    expect(accessCounts([
      { kind: 'person', canEdit: true }, { kind: 'person', canEdit: false }, { kind: 'team', canEdit: true },
    ])).toBe('2 people, 1 team, 0 groups; 2 can edit, 0 can comment')
    expect(accessCounts([{ kind: 'person', canEdit: false }])).toBe('1 person, 0 teams, 0 groups; 0 can edit, 0 can comment')
    expect(accessCounts([])).toBe('0 people, 0 teams, 0 groups; 0 can edit, 0 can comment')
  })
  it('counts who may comment apart from who may edit', () => {
    expect(accessCounts([
      { kind: 'person', canEdit: true, canComment: true }, { kind: 'group', canEdit: false, canComment: true }, { kind: 'team', canEdit: false, canComment: false },
    ])).toBe('1 person, 1 team, 1 group; 1 can edit, 1 can comment')
  })
})
