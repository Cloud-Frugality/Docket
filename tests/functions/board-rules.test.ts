// More of the boards' rules (boards.test.ts has the first of them): the comment level, a board that follows
// its client, archives, a column whose limit holds, a field held in every column, stale saves, a new card's
// checklist and files, pages of comments and the search.
import { describe, expect, it } from 'vitest'
import {
  ARCHIVED_BOARD,
  ARCHIVED_CARD,
  boardLevel,
  columnFullText,
  COMMENT_ONLY_BOARD,
  homeSeen,
  levelRefusal,
  MANAGERS_DELETE_CARDS,
  MANAGERS_ONLY,
  MAX_CARD_NEWS,
  MAX_COMMENTS,
  mayDeleteComment,
  mayEditComment,
  parseAccessEntries,
  parseArchiveDays,
  parseColumns,
  reaches,
  STALE_CARD,
  VIEW_ONLY_BOARD,
  type BoardCaller,
} from '../../supabase/functions/_shared/boards.ts'
import {
  addRefusal,
  copiedAnswers,
  heldIn,
  leaveRefusal,
  parseCardAnswers,
  parseFieldRules,
  rulesFromTemplate,
  setColumnStates,
  shownAnswers,
  storedFieldRules,
  takenText,
  templateOf,
  uniqueAnswers,
} from '../../supabase/functions/_shared/board-fields.ts'
import {
  copyTitle,
  filesText,
  parseBefore,
  parseCardSearch,
  parseChecklist,
  parseNewFileIds,
  parseRevision,
  parseSince,
  parseToday,
  threadPage,
} from '../../supabase/functions/_shared/board-cards.ts'
import { cardCreatedText, commentEditedText } from '../../supabase/functions/_shared/board-audit.ts'
import type { CategoryField } from '../../supabase/functions/_shared/document-fields.ts'

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
const TEAM = id(1)
const GROUP = id(3)
const ME = id(4)
const A = id(5)
const B = id(6)
const C = id(7)
const someone = (over: Partial<BoardCaller> = {}): BoardCaller => ({ callerId: ME, globalAdmin: false, teamIds: [], adminTeamIds: [], groupIds: [], ...over })
const text = (key: string, label: string, over: Partial<CategoryField> = {}): CategoryField => ({ key, label, type: 'text', options: [], required: false, ...over })

describe('the comment level', () => {
  it('sits between viewing and editing', () => {
    expect(reaches('comment', 'view')).toBe(true)
    expect(reaches('comment', 'comment')).toBe(true)
    expect(reaches('comment', 'edit')).toBe(false)
    expect(reaches('view', 'comment')).toBe(false)
    expect(reaches('edit', 'comment')).toBe(true)
    expect(reaches('manage', 'comment')).toBe(true)
  })
  it('is what a line that may comment but not edit gives', () => {
    expect(boardLevel(someone(), TEAM, [{ kind: 'person', id: ME, canEdit: false, canComment: true }])).toBe('comment')
    expect(boardLevel(someone({ groupIds: [GROUP] }), TEAM, [{ kind: 'group', id: GROUP, canEdit: false, canComment: true }])).toBe('comment')
    expect(boardLevel(someone(), TEAM, [{ kind: 'person', id: ME, canEdit: false, canComment: false }])).toBe('view')
  })
  it('gives the most any line gives', () => {
    const entries = [
      { kind: 'team' as const, id: TEAM, canEdit: false, canComment: true },
      { kind: 'person' as const, id: ME, canEdit: false, canComment: false },
    ]
    expect(boardLevel(someone({ teamIds: [TEAM] }), TEAM, entries)).toBe('comment')
    expect(boardLevel(someone({ teamIds: [TEAM] }), TEAM, [...entries, { kind: 'person', id: ME, canEdit: true, canComment: true }])).toBe('edit')
  })
  it('reads canComment, left out as no, and takes it from canEdit', () => {
    expect(parseAccessEntries([{ kind: 'person', id: ME, canComment: true }, { kind: 'group', id: GROUP }, { kind: 'team', id: TEAM, canEdit: true }])).toEqual({
      ok: true,
      entries: [
        { kind: 'person', id: ME, canEdit: false, canComment: true },
        { kind: 'group', id: GROUP, canEdit: false, canComment: false },
        { kind: 'team', id: TEAM, canEdit: true, canComment: true },
      ],
    })
    // Whatever is sent beside it, Can edit is Can comment too.
    expect(parseAccessEntries([{ kind: 'person', id: ME, canEdit: true, canComment: false }])).toEqual({
      ok: true, entries: [{ kind: 'person', id: ME, canEdit: true, canComment: true }],
    })
  })
  it('keeps Can comment for the same one sent twice if either says so', () => {
    expect(parseAccessEntries([{ kind: 'team', id: TEAM }, { kind: 'team', id: TEAM, canComment: true }])).toEqual({
      ok: true, entries: [{ kind: 'team', id: TEAM, canEdit: false, canComment: true }],
    })
  })
  it('lets someone who may comment change and delete their own comments, and nobody else’s', () => {
    expect(mayEditComment('comment', ME, ME)).toBe(true)
    expect(mayEditComment('comment', id(9), ME)).toBe(false)
    expect(mayEditComment('view', ME, ME)).toBe(false)
    expect(mayDeleteComment('comment', ME, ME)).toBe(true)
    expect(mayDeleteComment('comment', id(9), ME)).toBe(false)
    expect(mayDeleteComment('view', ME, ME)).toBe(false)
  })
  it('tells someone why their level is not enough', () => {
    expect(levelRefusal('view', 'comment')).toBe(VIEW_ONLY_BOARD)
    expect(levelRefusal('view', 'edit')).toBe(VIEW_ONLY_BOARD)
    expect(levelRefusal('comment', 'edit')).toBe(COMMENT_ONLY_BOARD)
    expect(levelRefusal('edit', 'manage')).toBe(MANAGERS_ONLY)
    expect(levelRefusal('comment', 'manage')).toBe(MANAGERS_ONLY)
  })
})

describe('homeSeen', () => {
  const clients = new Set([id(5)])
  const engagements = new Set([id(6)])
  it('lets through a board that belongs to nothing', () => {
    expect(homeSeen({ clientId: null, engagementId: null }, new Set(), new Set())).toBe(true)
  })
  it('goes by the client when the board has only a client', () => {
    expect(homeSeen({ clientId: id(5), engagementId: null }, clients, engagements)).toBe(true)
    expect(homeSeen({ clientId: id(8), engagementId: null }, clients, engagements)).toBe(false)
  })
  it('goes by the engagement when the board has one, whatever the client', () => {
    // Added to the engagement alone: its client is not seen, the engagement is.
    expect(homeSeen({ clientId: id(8), engagementId: id(6) }, clients, engagements)).toBe(true)
    // The client is seen but the engagement is locked away.
    expect(homeSeen({ clientId: id(5), engagementId: id(9) }, clients, engagements)).toBe(false)
  })
})

describe('archives', () => {
  it('reads after how many days finished cards are archived, or never', () => {
    expect(parseArchiveDays(null)).toEqual({ ok: true, days: null })
    expect(parseArchiveDays('')).toEqual({ ok: true, days: null })
    expect(parseArchiveDays(1)).toEqual({ ok: true, days: 1 })
    expect(parseArchiveDays('30')).toEqual({ ok: true, days: 30 })
    expect(parseArchiveDays(365)).toEqual({ ok: true, days: 365 })
  })
  it('refuses what is not a whole number of days from 1 to 365', () => {
    for (const wrong of [0, 366, 1.5, -3, 'soon', true, {}]) {
      expect(parseArchiveDays(wrong)).toEqual({ ok: false, error: 'archiveDoneDays must be a whole number from 1 to 365, or empty.' })
    }
  })
  it('says what to do about an archived board or card, and about a stale save', () => {
    expect(ARCHIVED_BOARD).toBe('Restore this board first.')
    expect(ARCHIVED_CARD).toBe('Restore this card first.')
    expect(STALE_CARD).toBe('Someone changed this card. Read it again.')
  })
})

describe('columns without a colour, and a limit that holds', () => {
  const newId = () => 'new'
  it('takes a column with no colour: grey when new, as it was when it stays', () => {
    const before = [{ id: A, colour: 'blue' as const, limitHolds: false, minHours: null, maxHours: null }]
    const parsed = parseColumns([{ id: A, name: 'To Do' }, { name: 'Next' }], [A], newId, before)
    expect(parsed.ok && parsed.columns.map((c) => c.colour)).toEqual(['blue', 'grey'])
  })
  it('still takes a colour that is sent, and refuses one it does not know', () => {
    const parsed = parseColumns([{ name: 'To Do', colour: 'red' }], [], newId)
    expect(parsed.ok && parsed.columns[0].colour).toBe('red')
    expect(parseColumns([{ name: 'To Do', colour: 'mauve' }], [], newId).ok).toBe(false)
  })
  it('reads limitHolds, off unless sent, and kept by a column that stays', () => {
    const before = [{ id: A, colour: 'grey' as const, limitHolds: true, minHours: null, maxHours: null }]
    const parsed = parseColumns([{ id: A, name: 'Doing', limit: 3 }, { name: 'New', limit: 2 }, { name: 'Held', limit: 2, limitHolds: true }], [A], newId, before)
    expect(parsed.ok && parsed.columns.map((c) => c.limitHolds)).toEqual([true, false, true])
    const off = parseColumns([{ id: A, name: 'Doing', limit: 3, limitHolds: false }], [A], newId, before)
    expect(off.ok && off.columns[0].limitHolds).toBe(false)
  })
  it('refuses a limitHolds that is not true or false', () => {
    expect(parseColumns([{ name: 'Doing', limitHolds: 'yes' }], [], newId)).toEqual({ ok: false, error: 'limitHolds of "Doing" must be true or false.' })
  })
  it('carries limitHolds into a template and a copy', () => {
    const columns = [{ id: A, name: 'Doing', colour: 'grey' as const, done: false, limit: 3, limitHolds: true, minHours: null, maxHours: null }]
    expect(templateOf(columns, [], []).columns[0].limitHolds).toBe(true)
  })
  it('names the column and its limit when it is full', () => {
    expect(columnFullText('In Progress', 3)).toBe('"In Progress" holds at most 3 cards.')
    expect(columnFullText('Review', 1)).toBe('"Review" holds at most 1 card.')
  })
})

describe('a field that must be answered before a card leaves any column', () => {
  const fields = [text('ref', 'Reference')]
  it('is taken with the fields and given back', () => {
    expect(parseFieldRules({ ref: { leaveAll: true } }, fields, [A, B])).toEqual({ ok: true, rules: { ref: { leaveAll: true } } })
    expect(parseFieldRules({ ref: { leaveAll: 'yes' } }, fields, [A, B])).toEqual({ ok: false, error: 'The leaveAll setting of "Reference" must be true or false.' })
  })
  it('says it all, so a list beside it is not kept, and false is nothing', () => {
    expect(storedFieldRules({ ref: { leaveAll: true, leave: [A], columns: [B] } }, fields, [A, B])).toEqual({ ref: { columns: [B], leaveAll: true } })
    expect(storedFieldRules({ ref: { leaveAll: false } }, fields, [A, B])).toEqual({})
  })
  it('holds a card in every column, one added later included', () => {
    const rules = { ref: { leaveAll: true as const } }
    expect(heldIn(rules, 'ref', A)).toBe(true)
    expect(heldIn(rules, 'ref', C)).toBe(true)
    expect(leaveRefusal(fields, rules, {}, C, 'Brand New')).toBe('Fill in "Reference" before moving this card out of "Brand New".')
    expect(leaveRefusal(fields, rules, { ref: 'R-1' }, C, 'Brand New')).toBeNull()
  })
  it('still goes by a list of columns', () => {
    const rules = { ref: { leave: [A] } }
    expect(heldIn(rules, 'ref', A)).toBe(true)
    expect(heldIn(rules, 'ref', B)).toBe(false)
    expect(leaveRefusal(fields, rules, {}, A, 'To Do')).toBe('Fill in "Reference" before moving this card out of "To Do".')
    expect(leaveRefusal(fields, rules, {}, B, 'Doing')).toBeNull()
  })
  it('never holds a card over a field that does not show in the column', () => {
    expect(leaveRefusal(fields, { ref: { leaveAll: true, columns: [B] } }, {}, A, 'To Do')).toBeNull()
  })
  it('becomes a list of the other columns when one column stops holding it', () => {
    const set = setColumnStates(fields, { ref: { leaveAll: true } }, [A, B, C], B, { ref: 'shown' })
    expect(set.ok && set.rules).toEqual({ ref: { leave: [A, C] } })
  })
  it('stays as it is when the column goes on holding it', () => {
    const set = setColumnStates(fields, { ref: { leaveAll: true } }, [A, B, C], B, { ref: 'leave' })
    expect(set.ok && set.rules).toEqual({ ref: { leaveAll: true } })
  })
  it('goes into a template and comes back out', () => {
    const columns = [A, B].map((columnId, at) => ({ id: columnId, name: `Column ${at}`, colour: 'grey' as const, done: false, limit: null, limitHolds: false, minHours: null, maxHours: null }))
    const kept = templateOf(columns, [], fields, { ref: { leaveAll: true } })
    expect(kept.rules).toEqual({ ref: { leaveAll: true } })
    expect(rulesFromTemplate(kept.rules, fields, [C])).toEqual({ ref: { leaveAll: true } })
  })
})

describe('moving a card into a column', () => {
  const fields = [text('ref', 'Reference'), text('owner', 'Owner', { required: true })]
  const rules = { ref: { add: [B] } }
  it('asks for what the column needs, in words about moving', () => {
    expect(addRefusal(fields, rules, { owner: 'Sam' }, B, true)).toBe('Fill in "Reference" to move this card here.')
    expect(addRefusal(fields, rules, {}, B, true)).toBe('Fill in "Reference" and "Owner" to move this card here.')
    expect(addRefusal(fields, rules, { owner: 'Sam', ref: 'R-1' }, B, true)).toBeNull()
  })
  it('keeps the words about adding for a new card', () => {
    expect(addRefusal(fields, rules, { owner: 'Sam' }, B)).toBe('Fill in "Reference" to add this card.')
  })
})

describe('an answer to a field that does not show in the card’s column', () => {
  const fields = [text('ref', 'Reference'), text('note', 'Note')]
  const rules = { ref: { columns: [B] } }
  it('survives a save that sends custom without it', () => {
    expect(parseCardAnswers(fields, rules, A, { note: 'New' }, { ref: 'R-1', note: 'Old' })).toEqual({ ok: true, values: { ref: 'R-1', note: 'New' } })
  })
  it('survives a save that sends it empty, or sends nothing at all', () => {
    expect(parseCardAnswers(fields, rules, A, { ref: '', note: 'New' }, { ref: 'R-1' })).toEqual({ ok: true, values: { ref: 'R-1', note: 'New' } })
    expect(parseCardAnswers(fields, rules, A, {}, { ref: 'R-1' })).toEqual({ ok: true, values: { ref: 'R-1' } })
  })
  it('is changed again once the card is in a column that shows it', () => {
    expect(parseCardAnswers(fields, rules, B, { ref: 'R-2' }, { ref: 'R-1' })).toEqual({ ok: true, values: { ref: 'R-2' } })
  })
})

describe('answers that must be unique', () => {
  const fields = [text('ref', 'Reference', { unique: true }), text('code', 'Code', { unique: true }), text('note', 'Note')]
  it('are the ones to unique fields that show in the column and have an answer', () => {
    const rules = { code: { columns: [B] } }
    expect(uniqueAnswers(fields, rules, A, { ref: 'R-1', code: 'C-1', note: 'x' })).toEqual({ ref: 'R-1' })
    expect(uniqueAnswers(fields, rules, B, { ref: 'R-1', code: 'C-1', note: 'x' })).toEqual({ ref: 'R-1', code: 'C-1' })
    expect(uniqueAnswers(fields, {}, A, { note: 'x' })).toEqual({})
  })
  it('tells someone which answer is taken, by the field’s name', () => {
    expect(takenText(fields, 'ref', { ref: 'R-1' })).toBe('"Reference" must be unique, and "R-1" is already used.')
  })
})

describe('parseRevision', () => {
  it('reads none sent as none, which saves whatever happened', () => {
    expect(parseRevision(undefined)).toEqual({ ok: true, revision: null })
    expect(parseRevision(null)).toEqual({ ok: true, revision: null })
  })
  it('takes a whole number from 0', () => {
    expect(parseRevision(0)).toEqual({ ok: true, revision: 0 })
    expect(parseRevision('7')).toEqual({ ok: true, revision: 7 })
  })
  it('refuses anything else', () => {
    for (const wrong of [-1, 1.5, 'latest', true, {}]) expect(parseRevision(wrong)).toEqual({ ok: false, error: 'revision must be a whole number.' })
  })
})

describe('what a new card starts with', () => {
  it('takes a checklist in order, each item with who it is for and its day', () => {
    expect(parseChecklist([{ text: ' Call  them ', assigneeId: ME.toUpperCase(), dueDate: '2026-12-20' }, { text: 'File it' }])).toEqual({
      ok: true,
      items: [{ text: 'Call them', assigneeId: ME, dueDate: '2026-12-20' }, { text: 'File it', assigneeId: null, dueDate: null }],
    })
  })
  it('reads no checklist as none', () => {
    expect(parseChecklist(undefined)).toEqual({ ok: true, items: [] })
    expect(parseChecklist([])).toEqual({ ok: true, items: [] })
  })
  it('refuses a checklist that is not a list, an item without text, a bad person or day, and more than 50', () => {
    expect(parseChecklist('one')).toEqual({ ok: false, error: 'checklist must be a list of items.' })
    expect(parseChecklist([{ text: ' ' }])).toEqual({ ok: false, error: 'A checklist item needs some text.' })
    expect(parseChecklist([{ text: 'x', assigneeId: 'me' }])).toEqual({ ok: false, error: 'assigneeId must be a person.' })
    expect(parseChecklist([{ text: 'x', dueDate: 'soon' }])).toEqual({ ok: false, error: 'The due date must be a date.' })
    expect(parseChecklist(Array.from({ length: 51 }, () => ({ text: 'x' })))).toEqual({ ok: false, error: 'A card can have at most 50 checklist items.' })
  })
  it('takes its files once each, none sent being none, 50 at most', () => {
    expect(parseNewFileIds(undefined)).toEqual({ ok: true, ids: [] })
    expect(parseNewFileIds([id(5), id(5), id(6)])).toEqual({ ok: true, ids: [id(5), id(6)] })
    expect(parseNewFileIds(['file'])).toEqual({ ok: false, error: 'fileIds must be a list of files.' })
    expect(parseNewFileIds(Array.from({ length: 51 }, (_, i) => `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`)))
      .toEqual({ ok: false, error: 'A card can have at most 50 files.' })
  })
  it('counts files for the audit log and never names them', () => {
    expect(filesText(1)).toBe('1 file')
    expect(filesText(3)).toBe('3 files')
  })
  it('says where a new card is and what came with it', () => {
    expect(cardCreatedText('To Do', 0, 0)).toBe('In "To Do"')
    expect(cardCreatedText('To Do', 1, 2)).toBe('In "To Do", 1 checklist item, 2 files')
    expect(cardCreatedText(null, 3, 1)).toBe('3 checklist items, 1 file')
    expect(cardCreatedText(null, 0, 0)).toBeNull()
  })
})

describe('pages of comments', () => {
  it('gives a page of threads oldest first, and says when there are more', () => {
    expect(threadPage([5, 4, 3, 2], 3)).toEqual({ threads: [3, 4, 5], more: true })
    expect(threadPage([5, 4, 3], 3)).toEqual({ threads: [3, 4, 5], more: false })
    expect(threadPage([], 3)).toEqual({ threads: [], more: false })
  })
  it('gives 30 threads at a time unless told otherwise', () => {
    const newest = Array.from({ length: 31 }, (_, i) => 31 - i)
    const page = threadPage(newest)
    expect(page.threads).toHaveLength(30)
    expect(page.threads[0]).toBe(2)
    expect(page.more).toBe(true)
  })
  it('takes the time a page ends before as it is sent, to the microsecond', () => {
    expect(parseBefore(' 2026-12-13T10:00:00.123456+00:00 ')).toEqual({ ok: true, before: '2026-12-13T10:00:00.123456+00:00' })
  })
  it('refuses a page with no time, or one that is not a time', () => {
    for (const wrong of [null, undefined, '', 'yesterday', 7]) expect(parseBefore(wrong).ok).toBe(false)
  })
})

describe('parseCardSearch', () => {
  it('needs two characters', () => {
    expect(parseCardSearch('a')).toEqual({ ok: false, error: 'Type at least 2 characters to search.' })
    expect(parseCardSearch('  a  ')).toEqual({ ok: false, error: 'Type at least 2 characters to search.' })
    expect(parseCardSearch(null)).toEqual({ ok: false, error: 'Type at least 2 characters to search.' })
  })
  it('looks for the words anywhere', () => {
    expect(parseCardSearch(' year  end ')).toEqual({ ok: true, pattern: '%year end%', number: null, code: null })
  })
  it('reads a number, with or without #, as a card’s number too', () => {
    expect(parseCardSearch('142')).toEqual({ ok: true, pattern: '%142%', number: 142, code: null })
    expect(parseCardSearch('#142')).toEqual({ ok: true, pattern: '%#142%', number: 142, code: null })
    expect(parseCardSearch('#7')).toEqual({ ok: true, pattern: '%#7%', number: 7, code: null })
    expect(parseCardSearch('142b')).toEqual({ ok: true, pattern: '%142b%', number: null, code: null })
  })
  it('reads % and _ as themselves', () => {
    expect(parseCardSearch('50%_x\\')).toEqual({ ok: true, pattern: '%50\\%\\_x\\\\%', number: null, code: null })
  })
  it('reads an ID, whole or in part and in any case, as a card’s ID too', () => {
    // With C- typed it is looked for from the start of the ID; without, anywhere in it.
    expect(parseCardSearch('C-7KQ4M9XA')).toMatchObject({ pattern: '%C-7KQ4M9XA%', code: 'C-7KQ4M9XA%' })
    expect(parseCardSearch('c-7kq')).toMatchObject({ code: 'C-7KQ%' })
    expect(parseCardSearch('C-7')).toMatchObject({ code: 'C-7%' })
    expect(parseCardSearch('7kq4m9xa')).toMatchObject({ code: '%7KQ4M9XA%' })
    expect(parseCardSearch('kq4m')).toMatchObject({ code: '%KQ4M%' })
    // Digits an ID can hold are a number and a piece of an ID at once.
    expect(parseCardSearch('234')).toMatchObject({ number: 234, code: '%234%' })
  })
  it('is not an ID with a character no ID has, or more than eight of them', () => {
    for (const q of ['C-', 'C-7KQ4M9XAB', '7KQ4M9XAB', 'B-7KQ4M9XA', 'C-7K Q4', 'oil', 'k0', 'a1', '#23']) {
      expect(parseCardSearch(q)).toMatchObject({ ok: true, code: null })
    }
  })
})

describe('the second round', () => {
  it('caps a card at 150 comments', () => {
    expect(MAX_COMMENTS).toBe(150)
  })
  it('names who a new card was given to, in order, and the card a copy came from', () => {
    expect(cardCreatedText('To Do', 1, 0, ['Ben Okafor', 'Ann Lee'])).toBe('In "To Do", for Ann Lee and Ben Okafor, 1 checklist item')
    expect(cardCreatedText('To Do', 0, 0, ['Ann Lee'])).toBe('In "To Do", for Ann Lee')
    expect(cardCreatedText('To Do', 0, 0, ['Cy', 'Ann', 'Ben'])).toBe('In "To Do", for Ann, Ben and Cy')
    expect(cardCreatedText('To Do', 2, 0, [], 12)).toBe('Copy of card 12, in "To Do", 2 checklist items')
    expect(cardCreatedText(null, 0, 0, [], 3)).toBe('Copy of card 3')
    expect(cardCreatedText('To Do', 0, 0, [], 12, 'C-7KQ4M9XA')).toBe('Copy of card 12 (C-7KQ4M9XA), in "To Do"')
  })
  it('says a comment was edited without saying what it says', () => {
    expect(commentEditedText(false, false)).toBe('Comment edited')
    expect(commentEditedText(true, false)).toBe('Reply edited')
    expect(commentEditedText(true, true)).toBe('Reply edited; mentions changed')
  })
  it('titles a copy, within the longest a title can be', () => {
    expect(copyTitle('Year end')).toBe('Copy of Year end')
    expect(copyTitle('x'.repeat(200))).toBe(`Copy of ${'x'.repeat(192)}`)
    expect(copyTitle('x'.repeat(200))).toHaveLength(200)
  })
  it('gives a copy the answers of the fields the board has, but never one that must be unique', () => {
    const fields = [text('ref', 'Reference', { unique: true }), text('note', 'Note')]
    expect(copiedAnswers(fields, { ref: 'A-1', note: 'Call first', gone: 'x' })).toEqual({ note: 'Call first' })
    expect(copiedAnswers(fields, null)).toEqual({})
  })
  it('refuses a copy that would lack a field a new card needs', () => {
    const fields = [text('ref', 'Reference', { unique: true, required: true })]
    expect(addRefusal(fields, {}, copiedAnswers(fields, { ref: 'A-1' }), id(8))).toBe('Fill in "Reference" to add this card.')
  })
  it('keeps for another board only the answers it has a field for', () => {
    expect(shownAnswers([text('note', 'Note')], { note: 'Call first', ref: 'A-1' })).toEqual({ note: 'Call first' })
  })
  it('says only managers delete a card', () => {
    expect(MANAGERS_DELETE_CARDS).toBe("Only this board's managers can delete a card. Archive it instead.")
  })
  it('reads the time the news is asked from as sent, and nothing else as one', () => {
    expect(parseSince('2026-12-14T10:00:00.123456Z')).toBe('2026-12-14T10:00:00.123456Z')
    expect(parseSince('2026-12-14T10:00:00.123456+00:00')).toBe('2026-12-14T10:00:00.123456+00:00')
    // A plus sign that was not escaped in the query string.
    expect(parseSince('2026-12-14T10:00:00.123456 02:00')).toBe('2026-12-14T10:00:00.123456+02:00')
    expect(parseSince(null)).toBeNull()
    expect(parseSince('')).toBeNull()
    expect(parseSince('yesterday')).toBeNull()
    expect(parseSince('2026-12-14')).toBeNull()
    expect(parseSince('2026-13-45T99:00:00Z')).toBeNull()
  })
  it("reads the caller's day, or falls back", () => {
    expect(parseToday('2026-12-14', '2026-01-01')).toBe('2026-12-14')
    expect(parseToday(null, '2026-01-01')).toBe('2026-01-01')
    expect(parseToday('14/12/2026', '2026-01-01')).toBe('2026-01-01')
  })
  it('has the news read hold at most 50 of each', () => {
    expect(MAX_CARD_NEWS).toBe(50)
  })
})
