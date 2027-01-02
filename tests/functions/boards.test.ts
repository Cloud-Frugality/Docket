import { describe, expect, it } from 'vitest'
import {
  boardLevel,
  columnMoves,
  DEFAULT_COLUMNS,
  DEFAULT_LABELS,
  mayDeleteComment,
  mayEditComment,
  parseAccessEntries,
  parseBoardDetails,
  parseColumns,
  parseColumnTimes,
  parseLabels,
  reaches,
  type BoardCaller,
} from '../../supabase/functions/_shared/boards.ts'
import {
  addRefusal,
  leaveRefusal,
  parseBoardFields,
  parseCardAnswers,
  parseFieldRules,
  requiredIn,
  rulesFromTemplate,
  setColumnStates,
  shownAnswers,
  showsIn,
  storedFieldRules,
  storedTemplate,
  templateOf,
  templateRules,
} from '../../supabase/functions/_shared/board-fields.ts'
import {
  CARD_ROLES,
  DEFAULT_CARD_ROLE,
  orderAssignees,
  CARD_PRIORITIES,
  CARD_STATUSES,
  joiningAssignees,
  parseCheckDetails,
  parseMentionIds,
  threadOf,
  parseCard,
  parseCheckOrder,
  parseCheckText,
  parseComment,
  parseFileIds,
  parseIndex,
} from '../../supabase/functions/_shared/board-cards.ts'
import { parseFormAnswers } from '../../supabase/functions/_shared/form-fields.ts'

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
const TEAM = id(1)
const OTHER_TEAM = id(2)
const GROUP = id(3)
const ME = id(4)
const someone = (over: Partial<BoardCaller> = {}): BoardCaller => ({ callerId: ME, globalAdmin: false, teamIds: [], adminTeamIds: [], groupIds: [], ...over })
// Ids handed out in order, as the function hands out random ones.
const counter = () => {
  let n = 0
  return () => `new-${++n}`
}

describe('boardLevel', () => {
  it("lets global admins and the board's team admins manage it, whatever its list says", () => {
    expect(boardLevel(someone({ globalAdmin: true }), TEAM, [])).toBe('manage')
    expect(boardLevel(someone({ teamIds: [TEAM], adminTeamIds: [TEAM] }), TEAM, [])).toBe('manage')
  })
  it('gives an admin of another team nothing', () => {
    expect(boardLevel(someone({ teamIds: [OTHER_TEAM], adminTeamIds: [OTHER_TEAM] }), TEAM, [])).toBe('none')
  })
  it("gives a member of the board's team nothing until the list names them", () => {
    expect(boardLevel(someone({ teamIds: [TEAM] }), TEAM, [])).toBe('none')
    expect(boardLevel(someone({ teamIds: [TEAM] }), TEAM, [{ kind: 'team', id: TEAM, canEdit: false, canComment: false }])).toBe('view')
  })
  it('reaches someone by name, through a team or through a group', () => {
    expect(boardLevel(someone(), TEAM, [{ kind: 'person', id: ME, canEdit: true, canComment: true }])).toBe('edit')
    expect(boardLevel(someone({ teamIds: [OTHER_TEAM] }), TEAM, [{ kind: 'team', id: OTHER_TEAM, canEdit: true, canComment: true }])).toBe('edit')
    expect(boardLevel(someone({ groupIds: [GROUP] }), TEAM, [{ kind: 'group', id: GROUP, canEdit: false, canComment: false }])).toBe('view')
  })
  it('never reads a team id as a group or a person', () => {
    expect(boardLevel(someone({ teamIds: [TEAM] }), TEAM, [{ kind: 'group', id: TEAM, canEdit: true, canComment: true }])).toBe('none')
    expect(boardLevel(someone(), TEAM, [{ kind: 'team', id: ME, canEdit: true, canComment: true }])).toBe('none')
  })
  it('gives the most any line gives', () => {
    const entries = [{ kind: 'team' as const, id: TEAM, canEdit: false, canComment: false }, { kind: 'person' as const, id: ME, canEdit: true, canComment: true }]
    expect(boardLevel(someone({ teamIds: [TEAM] }), TEAM, entries)).toBe('edit')
  })
  it('never lets a list make a manager', () => {
    expect(boardLevel(someone(), TEAM, [{ kind: 'person', id: ME, canEdit: true, canComment: true }])).not.toBe('manage')
  })
})

describe('reaches', () => {
  it('orders the levels', () => {
    expect(reaches('manage', 'edit')).toBe(true)
    expect(reaches('edit', 'edit')).toBe(true)
    expect(reaches('view', 'edit')).toBe(false)
    expect(reaches('none', 'view')).toBe(false)
  })
})

describe('mayDeleteComment', () => {
  it('lets someone who can edit delete their own, and a manager anyone’s', () => {
    expect(mayDeleteComment('edit', ME, ME)).toBe(true)
    expect(mayDeleteComment('edit', id(9), ME)).toBe(false)
    expect(mayDeleteComment('manage', id(9), ME)).toBe(true)
    expect(mayDeleteComment('manage', null, ME)).toBe(true)
  })
  it('keeps a viewer from deleting even their own', () => {
    expect(mayDeleteComment('view', ME, ME)).toBe(false)
  })
})

describe('mayEditComment', () => {
  it('lets only its author edit a comment, and only while they can change the board\'s cards', () => {
    expect(mayEditComment('edit', ME, ME)).toBe(true)
    expect(mayEditComment('manage', ME, ME)).toBe(true)
    expect(mayEditComment('view', ME, ME)).toBe(false)
    expect(mayEditComment('none', ME, ME)).toBe(false)
  })
  it('never lets anyone edit someone else\'s, a manager included', () => {
    expect(mayEditComment('edit', id(9), ME)).toBe(false)
    expect(mayEditComment('manage', id(9), ME)).toBe(false)
    expect(mayEditComment('manage', null, ME)).toBe(false)
  })
})

describe('parseCheckDetails', () => {
  it('reads only what is sent', () => {
    expect(parseCheckDetails({})).toEqual({ ok: true })
    expect(parseCheckDetails({ text: 'Book the room', done: true })).toEqual({ ok: true })
    expect(parseCheckDetails({ assigneeId: ME.toUpperCase() })).toEqual({ ok: true, assigneeId: ME })
    expect(parseCheckDetails({ dueDate: ' 2026-12-20 ' })).toEqual({ ok: true, dueDate: '2026-12-20' })
    expect(parseCheckDetails({ assigneeId: ME, dueDate: '2026-12-20' })).toEqual({ ok: true, assigneeId: ME, dueDate: '2026-12-20' })
  })
  it('clears either with null', () => {
    expect(parseCheckDetails({ assigneeId: null, dueDate: null })).toEqual({ ok: true, assigneeId: null, dueDate: null })
    expect(parseCheckDetails({ assigneeId: '', dueDate: '' })).toEqual({ ok: true, assigneeId: null, dueDate: null })
  })
  it('refuses someone who is not a person and a day that is not in the calendar', () => {
    for (const wrong of ['me', 7, true, [ME], {}]) expect(parseCheckDetails({ assigneeId: wrong })).toEqual({ ok: false, error: 'assigneeId must be a person.' })
    for (const wrong of ['2026-02-30', 'tomorrow', '20/12/2026', 20261220, true]) {
      expect(parseCheckDetails({ dueDate: wrong })).toEqual({ ok: false, error: 'The due date must be a date.' })
    }
  })
})

describe('replies and mentions', () => {
  it('takes the people a comment mentions once each, 20 at most', () => {
    expect(parseMentionIds([ME, ME.toUpperCase(), id(5)])).toEqual({ ok: true, ids: [ME, id(5)] })
    expect(parseMentionIds([])).toEqual({ ok: true, ids: [] })
    const many = (n: number) => Array.from({ length: n }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`)
    expect(parseMentionIds(many(20))).toMatchObject({ ok: true })
    expect(parseMentionIds(many(21))).toEqual({ ok: false, error: 'A comment can mention at most 20 people.' })
    // The same person many times over is one mention.
    expect(parseMentionIds(Array.from({ length: 30 }, () => ME))).toEqual({ ok: true, ids: [ME] })
  })
  it('reads nothing sent as no word on the mentions, which leaves them alone', () => {
    expect(parseMentionIds(undefined)).toEqual({ ok: true })
    expect(parseMentionIds(null)).toEqual({ ok: true })
  })
  it('refuses what is not a list of people', () => {
    for (const wrong of [ME, 'everyone', [ME, 'me'], [7], {}, true]) expect(parseMentionIds(wrong)).toEqual({ ok: false, error: 'mentionIds must be a list of people.' })
  })
  it('keeps a reply under the first comment of its thread, a reply to a reply included', () => {
    expect(threadOf({ id: id(5), parentId: null })).toBe(id(5))
    expect(threadOf({ id: id(6), parentId: id(5) })).toBe(id(5))
  })
})

describe('parseAccessEntries', () => {
  it('takes people, teams and groups, to view unless canEdit is true', () => {
    expect(parseAccessEntries([{ kind: 'person', id: ME, canEdit: true, canComment: true }, { kind: 'group', id: GROUP }])).toEqual({
      ok: true,
      entries: [{ kind: 'person', id: ME, canEdit: true, canComment: true }, { kind: 'group', id: GROUP, canEdit: false, canComment: false }],
    })
  })
  it('reads nothing sent as nobody', () => {
    expect(parseAccessEntries(undefined)).toEqual({ ok: true, entries: [] })
  })
  it('keeps one line for the same one sent twice, with Can edit if either says so', () => {
    expect(parseAccessEntries([{ kind: 'team', id: TEAM }, { kind: 'team', id: TEAM.toUpperCase(), canEdit: true, canComment: true }])).toEqual({
      ok: true,
      entries: [{ kind: 'team', id: TEAM, canEdit: true, canComment: true }],
    })
  })
  it('refuses an unknown kind, a bad id and too many', () => {
    expect(parseAccessEntries([{ kind: 'role', id: ME }]).ok).toBe(false)
    expect(parseAccessEntries([{ kind: 'person', id: 'me' }]).ok).toBe(false)
    expect(parseAccessEntries('everyone').ok).toBe(false)
    expect(parseAccessEntries(Array.from({ length: 201 }, (_, i) => ({ kind: 'person', id: `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111` }))).ok).toBe(false)
  })
})

describe('parseBoardDetails', () => {
  it('needs a name to create, and closes up its spaces', () => {
    expect(parseBoardDetails({}, true).ok).toBe(false)
    expect(parseBoardDetails({ name: '  Year   End ' }, true)).toEqual({ ok: true, name: 'Year End', description: '' })
  })
  it('reads only what is sent when changing', () => {
    expect(parseBoardDetails({}, false)).toEqual({ ok: true })
    expect(parseBoardDetails({ description: 'Line one\r\nLine two ' }, false)).toEqual({ ok: true, description: 'Line one\nLine two' })
    expect(parseBoardDetails({ name: ' ' }, false).ok).toBe(false)
  })
  it('caps the name and the description', () => {
    expect(parseBoardDetails({ name: 'x'.repeat(101) }, true).ok).toBe(false)
    expect(parseBoardDetails({ name: 'x', description: 'y'.repeat(4001) }, true).ok).toBe(false)
  })
})

describe('parseColumns', () => {
  const A = id(5)
  const B = id(6)
  it('keeps the columns the board has, gives new ones an id and says which were left out', () => {
    const parsed = parseColumns([{ id: B, name: 'Doing', colour: 'blue', done: false, limit: 3 }, { name: 'Done', colour: 'green', done: true }], [A, B], counter())
    expect(parsed).toEqual({
      ok: true,
      columns: [
        { id: B, name: 'Doing', colour: 'blue', done: false, limit: 3, limitHolds: false, minHours: null, maxHours: null },
        { id: 'new-1', name: 'Done', colour: 'green', done: true, limit: null, limitHolds: false, minHours: null, maxHours: null },
      ],
      removed: [A],
    })
  })
  it('starts a column grey with no limit and no times', () => {
    const parsed = parseColumns([{ name: 'To Do' }], [], counter())
    expect(parsed.ok && parsed.columns[0]).toEqual({ id: 'new-1', name: 'To Do', colour: 'grey', done: false, limit: null, limitHolds: false, minHours: null, maxHours: null })
  })
  it('keeps the times of a column that stays unless they are sent', () => {
    const before = [{ id: A, minHours: 4, maxHours: 48 }, { id: B, minHours: 2, maxHours: null }]
    const times = (raw: unknown[]) => {
      const parsed = parseColumns(raw, [A, B], counter(), before)
      return parsed.ok ? parsed.columns.map((c) => [c.minHours, c.maxHours]) : parsed.error
    }
    expect(times([{ id: A, name: 'A' }, { id: B, name: 'B' }, { name: 'C' }])).toEqual([[4, 48], [2, null], [null, null]])
    expect(times([{ id: A, name: 'A', minHours: null }, { id: B, name: 'B', maxHours: 8 }])).toEqual([[null, 48], [2, 8]])
    expect(times([{ id: A, name: 'A', minHours: 72 }])).toBe('The maximum time of "A" can\'t be shorter than the minimum.')
    expect(times([{ name: 'New', minHours: 0 }])).toBe('The minimum time of "New" must be a whole number of hours from 1 to 8760, or empty.')
  })
  it('needs at least one column, and takes 50 at most', () => {
    expect(parseColumns([], [A], counter()).ok).toBe(false)
    expect(parseColumns(undefined, [A], counter()).ok).toBe(false)
    expect(parseColumns(Array.from({ length: 51 }, (_, i) => ({ name: `C${i}` })), [], counter()).ok).toBe(false)
  })
  it('refuses two Done columns', () => {
    expect(parseColumns([{ name: 'A', done: true }, { name: 'B', done: true }], [], counter())).toEqual({ ok: false, error: 'Only one stage can be the Done stage.' })
  })
  it('refuses a missing or repeated name, capitals aside', () => {
    expect(parseColumns([{ name: ' ' }], [], counter()).ok).toBe(false)
    expect(parseColumns([{ name: 'Doing' }, { name: 'DOING' }], [], counter())).toEqual({ ok: false, error: 'Two stages are named "DOING".' })
  })
  it('refuses a colour that is not one of ours and a limit that is not a whole number from 1', () => {
    expect(parseColumns([{ name: 'A', colour: 'pink' }], [], counter()).ok).toBe(false)
    expect(parseColumns([{ name: 'A', limit: 0 }], [], counter()).ok).toBe(false)
    expect(parseColumns([{ name: 'A', limit: 2.5 }], [], counter()).ok).toBe(false)
    expect(parseColumns([{ name: 'A', limit: 1000 }], [], counter()).ok).toBe(false)
  })
  it("refuses an id the board does not have, and the same column twice", () => {
    expect(parseColumns([{ id: B, name: 'A' }], [A], counter()).ok).toBe(false)
    expect(parseColumns([{ id: A, name: 'A' }, { id: A, name: 'B' }], [A], counter()).ok).toBe(false)
    expect(parseColumns([{ id: 'x', name: 'A' }], [A], counter()).ok).toBe(false)
  })
})

describe('parseColumnTimes', () => {
  it('takes whole hours from 1 to 8760, or nothing', () => {
    expect(parseColumnTimes(4, 48)).toEqual({ ok: true, minHours: 4, maxHours: 48 })
    expect(parseColumnTimes(1, 8760)).toEqual({ ok: true, minHours: 1, maxHours: 8760 })
    expect(parseColumnTimes(24, 24)).toEqual({ ok: true, minHours: 24, maxHours: 24 })
    expect(parseColumnTimes(null, 12)).toEqual({ ok: true, minHours: null, maxHours: 12 })
    expect(parseColumnTimes(12, undefined)).toEqual({ ok: true, minHours: 12, maxHours: null })
    expect(parseColumnTimes('', null)).toEqual({ ok: true, minHours: null, maxHours: null })
  })
  it('refuses anything else, saying which', () => {
    const min = { ok: false, error: 'The minimum time must be a whole number of hours from 1 to 8760, or empty.' }
    const max = { ok: false, error: 'The maximum time must be a whole number of hours from 1 to 8760, or empty.' }
    for (const wrong of [0, -1, 1.5, 8761, 'soon', true, [4], {}]) {
      expect(parseColumnTimes(wrong, null)).toEqual(min)
      expect(parseColumnTimes(null, wrong)).toEqual(max)
    }
  })
  it('refuses a maximum shorter than the minimum', () => {
    expect(parseColumnTimes(48, 4)).toEqual({ ok: false, error: "The maximum time can't be shorter than the minimum." })
  })
})

describe('columnMoves', () => {
  const GONE = id(5)
  const KEPT = id(6)
  it('asks nothing for a removed column with no cards', () => {
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 0 }], [KEPT], undefined)).toEqual({ ok: true, moves: {} })
  })
  it('refuses a removed column with cards and nowhere to send them', () => {
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 2 }], [KEPT], {})).toEqual({
      ok: false,
      error: '"Old" has 2 cards. Choose the stage they move to before it is removed.',
    })
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 1 }], [KEPT], null)).toEqual({
      ok: false,
      error: '"Old" has 1 card. Choose the stage they move to before it is removed.',
    })
  })
  it('sends the cards to a column that stays', () => {
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 2 }], [KEPT], { [GONE]: KEPT })).toEqual({ ok: true, moves: { [GONE]: KEPT } })
  })
  it('refuses a target that is going too, or is not the board’s', () => {
    const OTHER = id(7)
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 2 }, { id: OTHER, name: 'Older', cards: 0 }], [KEPT], { [GONE]: OTHER }).ok).toBe(false)
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 2 }], [KEPT], { [GONE]: GONE }).ok).toBe(false)
    expect(columnMoves([{ id: GONE, name: 'Old', cards: 2 }], [KEPT], { [GONE]: 'the first one' }).ok).toBe(false)
  })
})

describe('parseLabels', () => {
  const A = id(5)
  it('keeps the labels the board has and gives new ones an id', () => {
    expect(parseLabels([{ id: A, name: 'Urgent', colour: 'red' }, { name: 'Later' }], [A], counter())).toEqual({
      ok: true,
      labels: [{ id: A, name: 'Urgent', colour: 'red' }, { id: 'new-1', name: 'Later', colour: 'grey' }],
    })
  })
  it('takes none at all', () => {
    expect(parseLabels([], [A], counter())).toEqual({ ok: true, labels: [] })
  })
  it('refuses a repeated name, an unknown colour, a stray id and more than 50', () => {
    expect(parseLabels([{ name: 'A' }, { name: 'a' }], [], counter()).ok).toBe(false)
    expect(parseLabels([{ name: 'A', colour: 'pink' }], [], counter()).ok).toBe(false)
    expect(parseLabels([{ id: A, name: 'A' }], [], counter()).ok).toBe(false)
    expect(parseLabels(Array.from({ length: 51 }, (_, i) => ({ name: `L${i}` })), [], counter()).ok).toBe(false)
  })
})

describe('parseBoardFields', () => {
  const text = { key: 'ref', label: 'Reference', type: 'text', unique: true }
  it("checks the fields as a form's are", () => {
    const parsed = parseBoardFields([text, { key: 'stage', label: 'Stage', type: 'choice', options: ['A', 'B'], required: true }], [])
    expect(parsed.ok && parsed.fields.map((f) => f.key)).toEqual(['ref', 'stage'])
    expect(parsed.ok && parsed.fields[0].unique).toBe(true)
    expect(parseBoardFields([{ key: 'stage', label: 'Stage', type: 'choice' }], []).ok).toBe(false)
  })
  it('takes a country field, with no choices to list', () => {
    const parsed = parseBoardFields([{ key: 'country', label: 'Country', type: 'country', default: 'za' }], [])
    expect(parsed.ok && parsed.fields).toEqual([{ key: 'country', label: 'Country', type: 'country', options: [], required: false, default: 'ZA' }])
    expect(parseBoardFields([{ key: 'country', label: 'Country', type: 'country', default: 'Zambia' }], []).ok).toBe(false)
  })
  it('lets a field wait on another of the board, never on a form field a board does not have', () => {
    expect(parseBoardFields([text, { key: 'why', label: 'Why', type: 'text', showWhen: { key: 'ref', values: [] } }], []).ok).toBe(true)
    expect(parseBoardFields([{ key: 'why', label: 'Why', type: 'text', showWhen: { key: 'built-in:name', values: [] } }], []).ok).toBe(false)
    expect(parseBoardFields([{ key: 'why', label: 'Why', type: 'text', showWhen: { key: 'gone', values: [] } }], []).ok).toBe(false)
  })
  it('keeps a saved field in its shape', () => {
    const before = parseBoardFields([text], [])
    expect(before.ok && parseBoardFields([{ ...text, type: 'number' }], before.fields).ok).toBe(false)
  })
  it('says a board, not a category, when there are too many', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ key: `f${i}`, label: `F${i}`, type: 'text' }))
    expect(parseBoardFields(many, [])).toEqual({ ok: false, error: 'A board can have at most 12 fields.' })
  })
})

describe("a card's answers", () => {
  const parsed = parseBoardFields([
    { key: 'ref', label: 'Reference', type: 'text', required: true },
    { key: 'hours', label: 'Hours', type: 'number', min: 0 },
  ], [])
  const fields = parsed.ok ? parsed.fields : []
  it("are checked by the forms' own rules", () => {
    expect(parseFormAnswers(fields, { ref: 'AB-1', hours: 3 })).toEqual({ ok: true, values: { ref: 'AB-1', hours: '3' } })
    expect(parseFormAnswers(fields, { hours: 3 })).toEqual({ ok: false, error: '"Reference" is required.' })
    expect(parseFormAnswers(fields, { ref: 'AB-1', hours: -1 }).ok).toBe(false)
  })
  it('go to the app without the ones to fields since removed', () => {
    expect(shownAnswers(fields, { ref: 'AB-1', old: 'kept but not shown', hours: '' })).toEqual({ ref: 'AB-1' })
    expect(shownAnswers(fields, null)).toEqual({})
  })
})

describe("a field's columns", () => {
  const A = id(5)
  const B = id(6)
  const parsed = parseBoardFields([
    { key: 'priority', label: 'Priority', type: 'choice', options: ['Low', 'High'], required: true },
    { key: 'owner', label: 'Owner', type: 'text', required: true },
    { key: 'why', label: 'Why', type: 'text', required: true, showWhen: { key: 'priority', values: ['High'] } },
    { key: 'hours', label: 'Hours', type: 'number', min: 0 },
  ], [])
  const fields = parsed.ok ? parsed.fields : []

  describe('parseFieldRules', () => {
    it('keeps the columns a field shows in and can’t be left without, each once', () => {
      expect(parseFieldRules({ owner: { columns: [B, B.toUpperCase()], leave: [B] }, hours: { leave: [A] } }, fields, [A, B]))
        .toEqual({ ok: true, rules: { owner: { columns: [B], leave: [B] }, hours: { leave: [A] } } })
    })
    it('keeps the columns a field is required in, and hidden', () => {
      expect(parseFieldRules({ owner: { add: [A, A], leave: [B] }, hours: { hidden: true } }, fields, [A, B]))
        .toEqual({ ok: true, rules: { owner: { add: [A], leave: [B] }, hours: { hidden: true } } })
      expect(parseFieldRules({ owner: { add: [], hidden: false }, hours: { hidden: null } }, fields, [A, B])).toEqual({ ok: true, rules: {} })
    })
    it('keeps no lists for a hidden field, as it shows nowhere', () => {
      expect(parseFieldRules({ owner: { hidden: true, columns: [A], add: [A], leave: [B] } }, fields, [A, B]))
        .toEqual({ ok: true, rules: { owner: { hidden: true } } })
    })
    it('refuses an add column the board does not have, and a hidden that is not true or false', () => {
      expect(parseFieldRules({ owner: { add: [id(9)] } }, fields, [A, B]))
        .toEqual({ ok: false, error: '"Owner" names a stage that is not one of this board\'s. Read the board again.' })
      expect(parseFieldRules({ owner: { add: A } }, fields, [A, B])).toEqual({ ok: false, error: 'The stages of "Owner" must be a list.' })
      expect(parseFieldRules({ owner: { hidden: 'yes' } }, fields, [A, B]))
        .toEqual({ ok: false, error: 'The hidden setting of "Owner" must be true or false.' })
    })
    it('leaves out a field with neither', () => {
      expect(parseFieldRules({ owner: { columns: [], leave: null }, hours: {}, priority: null }, fields, [A, B])).toEqual({ ok: true, rules: {} })
      expect(parseFieldRules({}, fields, [A, B])).toEqual({ ok: true, rules: {} })
    })
    it('refuses a field or a column the board does not have', () => {
      expect(parseFieldRules({ gone: { columns: [A] } }, fields, [A, B])).toEqual({ ok: false, error: "A rule sent is for a field that is not one of this board's." })
      expect(parseFieldRules({ owner: { leave: [id(9)] } }, fields, [A, B]))
        .toEqual({ ok: false, error: '"Owner" names a stage that is not one of this board\'s. Read the board again.' })
      expect(parseFieldRules({ owner: { columns: ['x'] } }, fields, [A, B]).ok).toBe(false)
    })
    it('refuses what is not rules', () => {
      expect(parseFieldRules([], fields, [A]).ok).toBe(false)
      expect(parseFieldRules(null, fields, [A]).ok).toBe(false)
      expect(parseFieldRules({ owner: [A] }, fields, [A]).ok).toBe(false)
      expect(parseFieldRules({ owner: { columns: A } }, fields, [A]).ok).toBe(false)
    })
  })

  describe('storedFieldRules', () => {
    const stored = { owner: { columns: [A, id(9)], leave: [id(9)] }, gone: { columns: [A] }, hours: { leave: [B] }, why: 'odd' }
    it('drops the fields and columns that have gone', () => {
      expect(storedFieldRules(stored, fields, [A, B])).toEqual({ owner: { columns: [A] }, hours: { leave: [B] } })
      expect(storedFieldRules(stored, fields.filter((f) => f.key !== 'hours'), [A, B])).toEqual({ owner: { columns: [A] } })
    })
    it('keeps every column when none are given to check against', () => {
      expect(storedFieldRules(stored, fields)).toEqual({ owner: { columns: [A, id(9)], leave: [id(9)] }, hours: { leave: [B] } })
    })
    it('reads nothing as no rules', () => {
      expect(storedFieldRules(null, fields, [A])).toEqual({})
    })
    it('takes a removed column out of add too, and keeps hidden', () => {
      const kept = { owner: { add: [A, id(9)] }, hours: { add: [id(9)] }, why: { hidden: true }, priority: { hidden: 'yes' } }
      expect(storedFieldRules(kept, fields, [A, B])).toEqual({ owner: { add: [A] }, why: { hidden: true } })
    })
  })

  it('shows a field in every column unless some are chosen', () => {
    expect(showsIn({}, 'owner', A)).toBe(true)
    expect(showsIn({ owner: { leave: [B] } }, 'owner', A)).toBe(true)
    expect(showsIn({ owner: { columns: [B] } }, 'owner', A)).toBe(false)
    expect(showsIn({ owner: { columns: [B] } }, 'owner', B)).toBe(true)
  })
  it('shows a hidden field in no column', () => {
    expect(showsIn({ owner: { hidden: true } }, 'owner', A)).toBe(false)
    expect(showsIn({ owner: { hidden: true } }, 'owner', B)).toBe(false)
    expect(showsIn({ owner: { hidden: true } }, 'hours', A)).toBe(true)
  })
  it('requires a field everywhere, or in the columns its rule names', () => {
    const hours = fields.find((f) => f.key === 'hours')!
    const owner = fields.find((f) => f.key === 'owner')!
    expect(requiredIn(hours, {}, A)).toBe(false)
    expect(requiredIn(hours, { hours: { add: [B] } }, A)).toBe(false)
    expect(requiredIn(hours, { hours: { add: [B] } }, B)).toBe(true)
    expect(requiredIn(owner, { owner: { add: [B] } }, A)).toBe(true)
  })

  describe('setColumnStates', () => {
    const C = id(7)
    const all = [A, B, C]
    const flags = (set: ReturnType<typeof setColumnStates>) => (set.ok ? Object.fromEntries(set.fields.map((f) => [f.key, f.required])) : null)
    const rulesOf = (set: ReturnType<typeof setColumnStates>) => (set.ok ? set.rules : null)
    const everywhere = { priority: true, owner: true, why: true, hours: false }

    it('hides a field in one column and leaves it in the others', () => {
      const set = setColumnStates(fields, {}, all, A, { hours: 'hidden' })
      expect(rulesOf(set)).toEqual({ hours: { columns: [B, C] } })
      expect(flags(set)).toEqual(everywhere)
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [A, B], add: [A, B], leave: [A, C] } }, all, A, { hours: 'hidden' })))
        .toEqual({ hours: { columns: [B], add: [B], leave: [C] } })
    })
    it('stores hidden when the last column it showed in goes', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [B], add: [B], leave: [B] } }, all, B, { hours: 'hidden' }))).toEqual({ hours: { hidden: true } })
      expect(rulesOf(setColumnStates(fields, {}, [A], A, { hours: 'hidden' }))).toEqual({ hours: { hidden: true } })
      // Hidden already, hiding again changes nothing.
      expect(rulesOf(setColumnStates(fields, { hours: { hidden: true } }, all, A, { hours: 'hidden' }))).toEqual({ hours: { hidden: true } })
    })
    it('shows a hidden field in that column alone', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { hidden: true } }, all, B, { hours: 'shown' }))).toEqual({ hours: { columns: [B] } })
      expect(rulesOf(setColumnStates(fields, { hours: { hidden: true } }, all, B, { hours: 'leave' }))).toEqual({ hours: { columns: [B], leave: [B] } })
    })
    it('adds the column to the ones a field shows in, in the order of the board', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [C] } }, all, A, { hours: 'shown' }))).toEqual({ hours: { columns: [A, C] } })
    })
    it('keeps every column as none listed', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [A, C], leave: [C] } }, all, B, { hours: 'shown' }))).toEqual({ hours: { leave: [C] } })
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [A] } }, [A], A, { hours: 'shown' }))).toEqual({})
    })
    it('shown takes the column out of add and leave', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { add: [A, B], leave: [A, C] } }, all, A, { hours: 'shown' }))).toEqual({ hours: { add: [B], leave: [C] } })
      expect(rulesOf(setColumnStates(fields, {}, all, A, { hours: 'shown' }))).toEqual({})
    })
    it('add and leave show the field and take the column from the other list', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [B], leave: [A, B] } }, all, A, { hours: 'add' })))
        .toEqual({ hours: { columns: [A, B], add: [A], leave: [B] } })
      expect(rulesOf(setColumnStates(fields, { hours: { add: [A, B] } }, all, A, { hours: 'leave' }))).toEqual({ hours: { add: [B], leave: [A] } })
      // Set twice, it is listed once.
      expect(rulesOf(setColumnStates(fields, { hours: { add: [A] } }, all, A, { hours: 'add' }))).toEqual({ hours: { add: [A] } })
    })
    it('makes a required field required in each column it showed in, so the others stay as they were', () => {
      const set = setColumnStates(fields, { owner: { columns: [A, B], leave: [B] } }, all, A, { owner: 'shown' })
      expect(flags(set)).toEqual({ ...everywhere, owner: false })
      expect(rulesOf(set)).toEqual({ owner: { columns: [A, B], add: [B], leave: [B] } })
      if (!set.ok) return
      expect(addRefusal(set.fields, set.rules, { priority: 'Low' }, A)).toBeNull()
      expect(addRefusal(set.fields, set.rules, { priority: 'Low' }, B)).toBe('Fill in "Owner" to add this card.')
      expect(parseCardAnswers(set.fields, set.rules, B, { priority: 'Low' }, {})).toEqual({ ok: false, error: '"Owner" is required.' })
    })
    it('keeps a required field required where it is set to add, and everywhere else it showed', () => {
      const set = setColumnStates(fields, {}, all, B, { owner: 'add' })
      expect(flags(set)).toEqual({ ...everywhere, owner: false })
      expect(rulesOf(set)).toEqual({ owner: { add: [A, B, C] } })
      const hidden = setColumnStates(fields, {}, all, B, { owner: 'hidden' })
      expect(rulesOf(hidden)).toEqual({ owner: { columns: [A, C], add: [A, C] } })
    })
    it('keeps only the flag changed on a field, and the other fields as they are', () => {
      const set = setColumnStates(fields, { hours: { leave: [B] }, owner: { columns: [C] } }, all, A, { priority: 'leave', why: 'hidden' })
      expect(flags(set)).toEqual({ priority: false, owner: true, why: false, hours: false })
      expect(rulesOf(set)).toEqual({
        priority: { add: [B, C], leave: [A] },
        owner: { columns: [C] },
        why: { columns: [B, C], add: [B, C] },
        hours: { leave: [B] },
      })
      if (!set.ok) return
      expect(set.fields[1]).toBe(fields[1])
      expect(set.fields[3]).toBe(fields[3])
      expect(set.fields[2]).toEqual({ ...fields[2], required: false })
    })
    it('changes nothing when no field is named', () => {
      const rules = { hours: { leave: [B] } }
      const set = setColumnStates(fields, rules, all, A, {})
      expect(rulesOf(set)).toEqual(rules)
      expect(flags(set)).toEqual(everywhere)
    })
    it('drops a column the board no longer has from the rules it touches', () => {
      expect(rulesOf(setColumnStates(fields, { hours: { columns: [A, id(9)], add: [id(9)] } }, all, B, { hours: 'shown' }))).toEqual({ hours: { columns: [A, B] } })
    })
    it('takes the column whatever its capitals', () => {
      expect(rulesOf(setColumnStates(fields, {}, all, A.toUpperCase(), { hours: 'leave' }))).toEqual({ hours: { leave: [A] } })
    })
    it('refuses what it can’t read', () => {
      expect(setColumnStates(fields, {}, all, A, ['hours'])).toEqual({ ok: false, error: 'fields must be an object of field keys and their settings.' })
      expect(setColumnStates(fields, {}, all, A, undefined)).toEqual({ ok: false, error: 'fields must be an object of field keys and their settings.' })
      expect(setColumnStates(fields, {}, all, id(9), { hours: 'shown' })).toEqual({ ok: false, error: "That stage is not one of this board's. Read the board again." })
      expect(setColumnStates(fields, {}, all, 7, { hours: 'shown' })).toEqual({ ok: false, error: "That stage is not one of this board's. Read the board again." })
      expect(setColumnStates(fields, {}, all, A, { gone: 'shown' })).toEqual({ ok: false, error: "A field sent is not one of this board's." })
      expect(setColumnStates(fields, {}, all, A, { hours: 'required' })).toEqual({ ok: false, error: "A field's setting must be hidden, shown, add or leave." })
      expect(setColumnStates(fields, {}, all, A, { hours: true })).toEqual({ ok: false, error: "A field's setting must be hidden, shown, add or leave." })
    })
  })

  describe('addRefusal', () => {
    it('asks for every required field that shows in the column, sent or not', () => {
      expect(addRefusal(fields, {}, {}, A)).toBe('Fill in "Priority" and "Owner" to add this card.')
      expect(addRefusal(fields, {}, undefined, A)).toBe('Fill in "Priority" and "Owner" to add this card.')
      expect(addRefusal(fields, {}, { priority: 'High', owner: '  ' }, A)).toBe('Fill in "Owner" and "Why" to add this card.')
      expect(addRefusal(fields, {}, { priority: 'High' }, A)).toBe('Fill in "Owner" and "Why" to add this card.')
      expect(addRefusal(fields, {}, { owner: 'Sam' }, A)).toBe('Fill in "Priority" to add this card.')
      expect(addRefusal(fields, {}, { priority: 'Low', owner: 'Sam' }, A)).toBeNull()
    })
    it('lists three as a sentence does', () => {
      expect(addRefusal(fields, {}, { priority: 'High' }, A)).toBe('Fill in "Owner" and "Why" to add this card.')
      const three = fields.map((f) => ({ ...f, required: true, showWhen: undefined }))
      expect(addRefusal(three, {}, { hours: 1 }, A)).toBe('Fill in "Priority", "Owner" and "Why" to add this card.')
    })
    it('never asks for one that does not show in the column', () => {
      const rules = { priority: { columns: [B] }, owner: { columns: [B] } }
      expect(addRefusal(fields, rules, {}, A)).toBeNull()
      expect(addRefusal(fields, rules, {}, B)).toBe('Fill in "Priority" and "Owner" to add this card.')
      expect(addRefusal(fields, { priority: { hidden: true }, owner: { hidden: true } }, {}, A)).toBeNull()
    })
    it('asks for a field required in that column alone', () => {
      const rules = { hours: { add: [B] } }
      const filled = { priority: 'Low', owner: 'Sam' }
      expect(addRefusal(fields, rules, filled, A)).toBeNull()
      expect(addRefusal(fields, rules, filled, B)).toBe('Fill in "Hours" to add this card.')
      expect(addRefusal(fields, rules, { ...filled, hours: 2 }, B)).toBeNull()
      // Not where it doesn't show.
      expect(addRefusal(fields, { hours: { columns: [A], add: [B] } }, filled, B)).toBeNull()
    })
  })

  describe('leaveRefusal', () => {
    const rules = { hours: { leave: [A] }, why: { leave: [A] }, owner: { columns: [B], leave: [A, B] } }
    it('holds a card until the fields of the column it leaves are answered', () => {
      expect(leaveRefusal(fields, rules, {}, A, 'In Review')).toBe('Fill in "Hours" before moving this card out of "In Review".')
      expect(leaveRefusal(fields, rules, { hours: '3' }, A, 'In Review')).toBeNull()
      expect(leaveRefusal(fields, rules, null, A, 'In Review')).toBe('Fill in "Hours" before moving this card out of "In Review".')
    })
    it('asks for a field that waits on another only while it shows', () => {
      expect(leaveRefusal(fields, rules, { priority: 'High' }, A, 'In Review')).toBe('Fill in "Why" and "Hours" before moving this card out of "In Review".')
      expect(leaveRefusal(fields, rules, { priority: 'Low', hours: '1' }, A, 'In Review')).toBeNull()
    })
    it('never asks for a field that does not show in that column, or holds a card in another', () => {
      expect(leaveRefusal(fields, rules, { hours: '1' }, A, 'In Review')).toBeNull()
      expect(leaveRefusal(fields, rules, {}, B, 'Done')).toBe('Fill in "Owner" before moving this card out of "Done".')
      expect(leaveRefusal(fields, {}, {}, A, 'In Review')).toBeNull()
    })
    it('never holds a card for a hidden field', () => {
      expect(leaveRefusal(fields, { hours: { hidden: true } }, {}, A, 'In Review')).toBeNull()
    })
    it('does not need the field to be required', () => {
      expect(fields.find((f) => f.key === 'hours')?.required).toBe(false)
    })
  })

  describe('parseCardAnswers', () => {
    const rules = { owner: { columns: [B] }, hours: { columns: [B] } }
    it('checks every field when none has columns chosen', () => {
      expect(parseCardAnswers(fields, {}, A, { priority: 'Low', owner: 'Sam', hours: 2 }, {}))
        .toEqual({ ok: true, values: { priority: 'Low', owner: 'Sam', hours: '2' } })
      expect(parseCardAnswers(fields, {}, A, { priority: 'Low' }, {})).toEqual({ ok: false, error: '"Owner" is required.' })
    })
    it('asks only for the required fields that show in the card’s column', () => {
      expect(parseCardAnswers(fields, rules, A, { priority: 'Low' }, {})).toEqual({ ok: true, values: { priority: 'Low' } })
      expect(parseCardAnswers(fields, rules, B, { priority: 'Low' }, {})).toEqual({ ok: false, error: '"Owner" is required.' })
    })
    it('asks for a field required in the card’s column alone', () => {
      const there = { hours: { add: [B] } }
      const filled = { priority: 'Low', owner: 'Sam' }
      expect(parseCardAnswers(fields, there, A, filled, {})).toEqual({ ok: true, values: filled })
      expect(parseCardAnswers(fields, there, B, filled, {})).toEqual({ ok: false, error: '"Hours" is required.' })
      expect(parseCardAnswers(fields, there, B, { ...filled, hours: 1 }, {})).toEqual({ ok: true, values: { ...filled, hours: '1' } })
    })
    it('keeps a hidden field’s answer and never asks for it', () => {
      expect(parseCardAnswers(fields, { owner: { hidden: true } }, A, { priority: 'Low', owner: 'New' }, { owner: 'Sam' }))
        .toEqual({ ok: true, values: { priority: 'Low', owner: 'Sam' } })
    })
    it('keeps the answers to fields of other columns as they are: not checked, not cleared', () => {
      const stored = { owner: 'Sam', hours: '-5', old: 'kept' }
      expect(parseCardAnswers(fields, rules, A, { priority: 'Low' }, stored))
        .toEqual({ ok: true, values: { priority: 'Low', owner: 'Sam', hours: '-5', old: 'kept' } })
      // What is sent for one is not taken.
      expect(parseCardAnswers(fields, rules, A, { priority: 'Low', owner: 'Someone Else', hours: 9 }, stored))
        .toEqual({ ok: true, values: { priority: 'Low', owner: 'Sam', hours: '-5', old: 'kept' } })
    })
    it('keeps one even while the field it waits on hides it', () => {
      const only = { why: { columns: [B] } }
      expect(parseCardAnswers(fields, only, A, { priority: 'Low', owner: 'Sam' }, { why: 'Because' }))
        .toEqual({ ok: true, values: { priority: 'Low', owner: 'Sam', why: 'Because' } })
    })
    it('still checks the fields that show', () => {
      expect(parseCardAnswers(fields, rules, A, { priority: 'Urgent' }, {}).ok).toBe(false)
      expect(parseCardAnswers(fields, rules, A, 'nope', {}).ok).toBe(false)
    })
  })
})

describe('templates and copies', () => {
  const columns = [
    { id: id(5), name: 'To Do', colour: 'grey' as const, done: false, limit: 5, limitHolds: false, minHours: 4, maxHours: 48 },
    { id: id(6), name: 'Done', colour: 'green' as const, done: true, limit: null, limitHolds: false, minHours: null, maxHours: null },
  ]
  const labels = [{ id: id(7), name: 'Urgent', colour: 'red' as const }]
  const fields = [{ key: 'ref', label: 'Reference', type: 'text' as const, options: [], required: false }]
  it("keeps a board's set-up without its ids", () => {
    expect(templateOf(columns, labels, fields)).toEqual({
      columns: [
        { name: 'To Do', colour: 'grey', done: false, limit: 5, limitHolds: false, minHours: 4, maxHours: 48 },
        { name: 'Done', colour: 'green', done: true, limit: null, limitHolds: false, minHours: null, maxHours: null },
      ],
      labels: [{ name: 'Urgent', colour: 'red' }],
      fields,
      rules: {},
    })
  })
  it('keeps the rules by each column’s place, and gives them back to the new board’s columns', () => {
    const kept = templateOf(columns, labels, fields, { ref: { columns: [id(6)], leave: [id(5), id(6)] } })
    expect(kept.rules).toEqual({ ref: { columns: [1], leave: [0, 1] } })
    const stored = storedTemplate(JSON.parse(JSON.stringify({ ...kept, field_rules: kept.rules })))
    expect(stored).toEqual(kept)
    expect(rulesFromTemplate(stored.rules, fields, [id(8), id(9)])).toEqual({ ref: { columns: [id(9)], leave: [id(8), id(9)] } })
  })
  it('keeps add by place and hidden as it is', () => {
    const more = [...fields, { key: 'note', label: 'Note', type: 'text' as const, options: [], required: false }]
    const kept = templateOf(columns, labels, more, { ref: { add: [id(6)], leave: [id(5)] }, note: { hidden: true } })
    expect(kept.rules).toEqual({ ref: { add: [1], leave: [0] }, note: { hidden: true } })
    const stored = storedTemplate(JSON.parse(JSON.stringify({ ...kept, field_rules: kept.rules })))
    expect(stored).toEqual(kept)
    expect(rulesFromTemplate(stored.rules, more, [id(8), id(9)])).toEqual({ ref: { add: [id(9)], leave: [id(8)] }, note: { hidden: true } })
  })
  it('reads a template’s rules forgivingly', () => {
    const raw = { ref: { columns: [1, 1, 7, -1, 'x'], leave: 'no' }, gone: { columns: [0] }, odd: 3 }
    expect(rulesFromTemplate(raw, fields, [id(8), id(9)])).toEqual({ ref: { columns: [id(9)] } })
    expect(rulesFromTemplate(null, fields, [id(8)])).toEqual({})
    // Over columns that could not be read, the places mean nothing.
    expect(storedTemplate({ columns: 'nope', fields, field_rules: { ref: { columns: [0] } } }).rules).toEqual({})
  })
  it('leaves a column the board no longer has out of a template', () => {
    expect(templateRules({ ref: { columns: [id(9)], leave: [id(5)] }, other: { leave: [id(9)] } }, [id(5), id(6)])).toEqual({ ref: { leave: [0] } })
  })
  it('reads a stored template back the same', () => {
    const kept = templateOf(columns, labels, fields)
    expect(storedTemplate(JSON.parse(JSON.stringify(kept)))).toEqual(kept)
  })
  it('never carries an id a stored template happens to hold', () => {
    const read = storedTemplate({ columns: [{ id: id(5), name: 'Only' }], labels: [{ id: id(7), name: 'L' }], fields: [] })
    expect(read.columns).toEqual([{ name: 'Only', colour: 'grey', done: false, limit: null, limitHolds: false, minHours: null, maxHours: null }])
    expect(read.labels).toEqual([{ name: 'L', colour: 'grey' }])
  })
  it('starts as a new board does when its columns can’t be read', () => {
    expect(storedTemplate({ columns: 'nope', labels: null, fields: 7 })).toEqual({ columns: [...DEFAULT_COLUMNS], labels: [], fields: [], rules: {} })
  })
  it('gives a new board To Do, In Progress and Done, with Done the Done column', () => {
    expect(DEFAULT_COLUMNS.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Done'])
    expect(DEFAULT_COLUMNS.filter((c) => c.done).map((c) => c.name)).toEqual(['Done'])
    expect(DEFAULT_LABELS.map((l) => `${l.name}:${l.colour}`)).toEqual(['Critical:red', 'High:orange', 'Medium:yellow', 'Low:green'])
  })
})

describe('parseCard', () => {
  const LABEL = id(5)
  it('needs a title to create, and starts the rest empty', () => {
    expect(parseCard({}, [], true)).toEqual({ ok: false, error: 'A card needs a title.' })
    expect(parseCard({ title: ' File the   return ' }, [], true)).toEqual({
      ok: true,
      card: { title: 'File the return', description: '', dueDate: null, assigneeIds: [], labelIds: [], status: 'not_started', priority: 'medium' },
    })
  })
  it('knows the four statuses and the four priorities', () => {
    expect(CARD_STATUSES).toEqual(['not_started', 'in_progress', 'blocked', 'completed'])
    expect(CARD_PRIORITIES).toEqual(['low', 'medium', 'important', 'urgent'])
  })
  it('takes any status and priority of the lists, creating or changing', () => {
    for (const status of CARD_STATUSES) {
      expect(parseCard({ status }, [], false)).toEqual({ ok: true, card: { status } })
      expect(parseCard({ title: 'A', status }, [], true)).toMatchObject({ ok: true, card: { status, priority: 'medium' } })
    }
    for (const priority of CARD_PRIORITIES) {
      expect(parseCard({ priority }, [], false)).toEqual({ ok: true, card: { priority } })
      expect(parseCard({ title: 'A', priority }, [], true)).toMatchObject({ ok: true, card: { status: 'not_started', priority } })
    }
  })
  it('leaves the status and priority as they are when a change sends neither, or null', () => {
    expect(parseCard({ title: 'A' }, [], false)).toEqual({ ok: true, card: { title: 'A' } })
    expect(parseCard({ status: null, priority: null }, [], false)).toEqual({ ok: true, card: {} })
    expect(parseCard({ title: 'A', status: null, priority: null }, [], true)).toMatchObject({ ok: true, card: { status: 'not_started', priority: 'medium' } })
  })
  it('refuses a status or a priority that is not one of the lists', () => {
    const status = { ok: false, error: 'status must be not_started, in_progress, blocked or completed.' }
    const priority = { ok: false, error: 'priority must be low, medium, important or urgent.' }
    for (const wrong of ['done', 'Completed', '', 3, true, ['blocked'], {}]) {
      expect(parseCard({ status: wrong }, [], false)).toEqual(status)
      expect(parseCard({ title: 'A', status: wrong }, [], true)).toEqual(status)
      expect(parseCard({ priority: wrong }, [], false)).toEqual(priority)
      expect(parseCard({ title: 'A', priority: wrong }, [], true)).toEqual(priority)
    }
    expect(parseCard({ status: 'urgent' }, [], false)).toEqual(status)
    expect(parseCard({ priority: 'blocked' }, [], false)).toEqual(priority)
  })
  it('reads only what is sent when changing', () => {
    expect(parseCard({}, [], false)).toEqual({ ok: true, card: {} })
    expect(parseCard({ dueDate: '2026-12-31' }, [], false)).toEqual({ ok: true, card: { dueDate: '2026-12-31' } })
  })
  it('clears the due date with null and refuses a day that is not one', () => {
    expect(parseCard({ dueDate: null }, [], false)).toEqual({ ok: true, card: { dueDate: null } })
    expect(parseCard({ dueDate: '2026-02-30' }, [], false).ok).toBe(false)
    expect(parseCard({ dueDate: 'tomorrow' }, [], false).ok).toBe(false)
  })
  it('takes each person once, and 20 at most', () => {
    expect(parseCard({ assigneeIds: [ME, ME.toUpperCase()] }, [], false)).toEqual({ ok: true, card: { assigneeIds: [ME] } })
    expect(parseCard({ assigneeIds: ['me'] }, [], false).ok).toBe(false)
    expect(parseCard({ assigneeIds: ME }, [], false).ok).toBe(false)
    expect(parseCard({ assigneeIds: Array.from({ length: 21 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`) }, [], false).ok).toBe(false)
  })
  it('knows the five roles, and starts a person as responsible', () => {
    expect(CARD_ROLES).toEqual(['responsible', 'accountable', 'consulted', 'informed', 'involved'])
    expect(DEFAULT_CARD_ROLE).toBe('responsible')
  })
  it('takes the people with their roles, a role left out being responsible', () => {
    const A = id(5)
    const B = id(6)
    expect(parseCard({ assignees: [{ id: A, role: 'accountable' }, { id: B.toUpperCase() }] }, [], false))
      .toEqual({ ok: true, card: { assigneeIds: [A, B], roles: { [A]: 'accountable', [B]: 'responsible' } } })
    expect(parseCard({ assignees: [{ id: A, role: null }] }, [], false)).toEqual({ ok: true, card: { assigneeIds: [A], roles: { [A]: 'responsible' } } })
    expect(parseCard({ title: 'A', assignees: [{ id: A, role: 'informed' }] }, [], true)).toMatchObject({ ok: true, card: { assigneeIds: [A], roles: { [A]: 'informed' } } })
    for (const role of CARD_ROLES) expect(parseCard({ assignees: [{ id: A, role }] }, [], false)).toMatchObject({ ok: true, card: { roles: { [A]: role } } })
  })
  it('lets any number be responsible, none included', () => {
    expect(parseCard({ assignees: [{ id: id(5) }, { id: id(6) }, { id: id(7), role: 'responsible' }] }, [], false)).toMatchObject({ ok: true })
    expect(parseCard({ assignees: [{ id: id(5), role: 'informed' }] }, [], false)).toMatchObject({ ok: true })
    expect(parseCard({ assignees: [] }, [], false)).toEqual({ ok: true, card: { assigneeIds: [], roles: {} } })
  })
  it('says nothing of roles for the older assigneeIds, so whoever is on the card keeps theirs', () => {
    expect(parseCard({ assigneeIds: [id(5)] }, [], false)).toEqual({ ok: true, card: { assigneeIds: [id(5)] } })
    expect(parseCard({ title: 'A' }, [], true)).toMatchObject({ ok: true, card: { assigneeIds: [] } })
    expect(parseCard({ title: 'A' }, [], true).ok && 'roles' in (parseCard({ title: 'A' }, [], true) as { card: object }).card).toBe(false)
    expect(parseCard({ assignees: null, assigneeIds: [id(5)] }, [], false)).toEqual({ ok: true, card: { assigneeIds: [id(5)] } })
  })
  it('reads assignees when both are sent', () => {
    expect(parseCard({ assigneeIds: [id(5), id(6)], assignees: [{ id: id(7), role: 'consulted' }] }, [], false))
      .toEqual({ ok: true, card: { assigneeIds: [id(7)], roles: { [id(7)]: 'consulted' } } })
  })
  it('leaves the people alone when a change sends neither', () => {
    expect(parseCard({ status: 'blocked' }, [], false)).toEqual({ ok: true, card: { status: 'blocked' } })
  })
  it('refuses a role that is not one of the five, a person twice and what is not a list of people', () => {
    const role = { ok: false, error: 'role must be responsible, accountable, consulted, informed or involved.' }
    for (const wrong of ['owner', 'Responsible', '', 3, true]) expect(parseCard({ assignees: [{ id: id(5), role: wrong }] }, [], false)).toEqual(role)
    expect(parseCard({ assignees: [{ id: id(5) }, { id: id(5).toUpperCase(), role: 'informed' }] }, [], false))
      .toEqual({ ok: false, error: 'A person can be on a card only once.' })
    const list = { ok: false, error: 'assignees must be a list of people.' }
    expect(parseCard({ assignees: id(5) }, [], false)).toEqual(list)
    expect(parseCard({ assignees: [id(5)] }, [], false)).toEqual(list)
    expect(parseCard({ assignees: [{ id: 'me' }] }, [], false)).toEqual(list)
    expect(parseCard({ assignees: Array.from({ length: 21 }, (_, i) => ({ id: `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111` })) }, [], false))
      .toEqual({ ok: false, error: 'A card can have at most 20 people on it.' })
  })
  it('shows whoever is responsible first, then the rest, each by when they were added and then by name', () => {
    const person = (displayName: string, role: string, addedAt: string) => ({ displayName, role, addedAt })
    const ordered = orderAssignees([
      person('Zane', 'informed', '2026-12-01T09:00:00+00:00'),
      person('Thandi', 'responsible', '2026-12-03T09:00:00+00:00'),
      person('Asha', 'accountable', '2026-12-02T09:00:00+00:00'),
      person('Ben', 'responsible', '2026-12-02T09:00:00+00:00'),
      person('Ana', 'responsible', '2026-12-02T09:00:00+00:00'),
      person('Cara', 'consulted', '2026-12-01T09:00:00.5+00:00'),
    ])
    expect(ordered.map((p) => p.displayName)).toEqual(['Ana', 'Ben', 'Thandi', 'Zane', 'Cara', 'Asha'])
    expect(orderAssignees([])).toEqual([])
  })
  it("takes only the board's labels", () => {
    expect(parseCard({ labelIds: [LABEL] }, [LABEL], false)).toEqual({ ok: true, card: { labelIds: [LABEL] } })
    expect(parseCard({ labelIds: [id(6)] }, [LABEL], false)).toEqual({ ok: false, error: "A label on the card is not one of this board's." })
  })
  it('caps the title and the description', () => {
    expect(parseCard({ title: 'x'.repeat(201) }, [], true).ok).toBe(false)
    expect(parseCard({ title: 'x', description: 'y'.repeat(4001) }, [], true).ok).toBe(false)
  })
})

describe('parseIndex', () => {
  it('reads nothing sent as the end of the column', () => {
    expect(parseIndex(undefined)).toEqual({ ok: true, index: null })
    expect(parseIndex(null)).toEqual({ ok: true, index: null })
  })
  it('takes a whole number from 0', () => {
    expect(parseIndex(0)).toEqual({ ok: true, index: 0 })
    expect(parseIndex(7)).toEqual({ ok: true, index: 7 })
  })
  it('refuses anything else', () => {
    expect(parseIndex(-1).ok).toBe(false)
    expect(parseIndex(1.5).ok).toBe(false)
    expect(parseIndex('first').ok).toBe(false)
    expect(parseIndex(true).ok).toBe(false)
  })
})

describe('joiningAssignees', () => {
  it('is the people a save adds, so someone already on the card is not checked again', () => {
    expect(joiningAssignees([id(5), id(6)], [id(5)])).toEqual([id(6)])
    expect(joiningAssignees([], [id(5)])).toEqual([])
  })
})

describe('checklists, comments and files', () => {
  it('needs text in a checklist item, 200 characters at most', () => {
    expect(parseCheckText(' Call the  client ')).toEqual({ ok: true, text: 'Call the client' })
    expect(parseCheckText('').ok).toBe(false)
    expect(parseCheckText('x'.repeat(201)).ok).toBe(false)
  })
  it('keeps the line breaks of a comment, 4,000 characters at most', () => {
    expect(parseComment(' One\r\nTwo ')).toEqual({ ok: true, body: 'One\nTwo' })
    expect(parseComment(' ').ok).toBe(false)
    expect(parseComment('x'.repeat(4001)).ok).toBe(false)
  })
  it('takes a new order only when it names every item once', () => {
    expect(parseCheckOrder([id(6), id(5)], [id(5), id(6)])).toEqual({ ok: true, ids: [id(6), id(5)] })
    expect(parseCheckOrder([id(5)], [id(5), id(6)]).ok).toBe(false)
    expect(parseCheckOrder([id(5), id(7)], [id(5), id(6)]).ok).toBe(false)
    expect(parseCheckOrder([id(5), id(5)], [id(5), id(6)]).ok).toBe(false)
    expect(parseCheckOrder('all', []).ok).toBe(false)
  })
  it('takes the files to attach once each, 50 at most', () => {
    expect(parseFileIds([id(5), id(5)])).toEqual({ ok: true, ids: [id(5)] })
    expect(parseFileIds([]).ok).toBe(false)
    expect(parseFileIds(['file']).ok).toBe(false)
    expect(parseFileIds(Array.from({ length: 51 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`)).ok).toBe(false)
  })
})
