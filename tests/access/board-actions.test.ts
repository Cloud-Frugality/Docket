// The board function's changes and reads, run against the database of the test project. boards.test.ts
// proves who stands where; this file proves what the handlers then do: an id from a board the caller can't
// see or can only view, a move's order, threads of comments, the caps, deleting, copying and moving a
// card, and the ID each card and board is given. The handlers run in this process as one of the world's people (board-runner.ts says how, and what
// that leaves out). Run with `npm run test:access`.
//
// The tests in a block lean on the ones before them, as a board's cards do, so they run in the order written.
// The boards made here are deleted at the end. The audit lines the handlers write are not: nothing deletes
// those, by design, and they name only these test boards.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ARCHIVED_CARD, COMMENT_ONLY_BOARD, MANAGERS_DELETE_CARDS, VIEW_ONLY_BOARD,
} from '../../supabase/functions/_shared/boards.ts'
import { act, read, type Answer, type Json } from './board-runner.ts'
import { idList, lit, sql, type Row } from './db.ts'
import { resetAndSeed } from './seed.ts'
import { item, otherId, person, personId, teamId, type PersonKey } from './world.ts'

// ---------------------------------------------------------------- the boards
//
//   P  Actions   team A   Mia views, Max comments, Abby edits. Tara (the team's admin) and Gail manage.
//                         To Do, Doing (holds at most 2), Done.
//   Q  Second    team A   Abby and Mia edit. Inbox, Held (holds at most 1).
//   R  Hidden    team A   Only Ben, by name. Abby, Mia and Max have no sign of it.
//   S  Far       team B   Abby edits. Another team's board.

const P = otherId('a', 11)
const Q = otherId('a', 12)
const R = otherId('a', 13)
const S = otherId('a', 14)
const P_TODO = otherId('b', 11)
const P_DOING = otherId('b', 12)
const P_DONE = otherId('b', 13)
const Q_INBOX = otherId('b', 14)
const Q_HELD = otherId('b', 15)
const R_TODO = otherId('b', 16)
const S_TODO = otherId('b', 17)
const R_CARD = otherId('c', 11)
const R_COMMENT = otherId('d', 11)
const R_CHECK = otherId('e', 11)
const P_LABEL = otherId('f', 11)
const MSA = item('msa').id
const BOARDS = [P, Q, R, S]

const who = (key: PersonKey) => lit(personId(key))

function boardsSql(): string {
  const gail = who('gail')
  const entry = (board: string, key: PersonKey, can: 'view' | 'comment' | 'edit') => `(${lit(board)}, 'person', ${who(key)}, ${can === 'edit'}, ${can !== 'view'})`
  return `
    insert into public.boards (id, team_id, name, created_by) values
      (${lit(P)}, ${lit(teamId('A'))}, 'Access test: Actions', ${gail}),
      (${lit(Q)}, ${lit(teamId('A'))}, 'Access test: Second', ${gail}),
      (${lit(R)}, ${lit(teamId('A'))}, 'Access test: Hidden', ${gail}),
      (${lit(S)}, ${lit(teamId('B'))}, 'Access test: Far', ${gail});
    insert into public.board_columns (id, board_id, name, pos, done, card_limit, limit_holds) values
      (${lit(P_TODO)}, ${lit(P)}, 'To Do', 0, false, null, false),
      (${lit(P_DOING)}, ${lit(P)}, 'Doing', 1, false, 2, true),
      (${lit(P_DONE)}, ${lit(P)}, 'Done', 2, true, null, false),
      (${lit(Q_INBOX)}, ${lit(Q)}, 'Inbox', 0, false, null, false),
      (${lit(Q_HELD)}, ${lit(Q)}, 'Held', 1, false, 1, true),
      (${lit(R_TODO)}, ${lit(R)}, 'To Do', 0, false, null, false),
      (${lit(S_TODO)}, ${lit(S)}, 'To Do', 0, false, null, false);
    insert into public.board_labels (id, board_id, name, pos) values (${lit(P_LABEL)}, ${lit(P)}, 'Urgent', 0);
    insert into public.board_access (board_id, principal_kind, principal_id, can_edit, can_comment) values
      ${[entry(P, 'mia', 'view'), entry(P, 'max', 'comment'), entry(P, 'abby', 'edit'), entry(Q, 'abby', 'edit'), entry(Q, 'mia', 'edit'),
        entry(R, 'ben', 'edit'), entry(S, 'abby', 'edit')].join(', ')};
    insert into public.board_cards (id, board_id, column_id, pos, number, title, created_by)
      values (${lit(R_CARD)}, ${lit(R)}, ${lit(R_TODO)}, 1024, 1, 'Hidden card', ${gail});
    insert into public.board_card_numbers (board_id, last) values (${lit(R)}, 1);
    insert into public.board_card_comments (id, card_id, author, body) values (${lit(R_COMMENT)}, ${lit(R_CARD)}, ${gail}, 'Hidden comment');
    insert into public.board_card_checks (id, card_id, text, pos) values (${lit(R_CHECK)}, ${lit(R_CARD)}, 'Hidden item', 0);
    insert into public.board_card_files (card_id, file_id, added_by) values (${lit(R_CARD)}, ${lit(MSA)}, ${gail});
  `
}

// ---------------------------------------------------------------- helpers

/** The answer was a yes: its body. */
function yes(answer: Answer): Json {
  expect(answer.body.error).toBeUndefined()
  expect(answer.status).toBe(200)
  return answer.body
}

/** The answer was this refusal. */
function refused(answer: Answer, status: number, message: string): void {
  expect(answer.body.error).toBe(message)
  expect(answer.status).toBe(status)
}

/** A new card by Abby on P, and its id. */
async function newCard(title: string, columnId = P_TODO, more: Json = {}): Promise<string> {
  return String(yes(await act('abby', 'create_card', { boardId: P, columnId, title, ...more })).id)
}

/** The titles of a column's cards on the board, first to last. */
async function titles(columnId: string): Promise<string[]> {
  const rows = await sql(`select title from public.board_cards where column_id = ${lit(columnId)} and archived_at is null order by pos, id`)
  return rows.map((r) => String(r.title))
}

/** One card's row, or undefined when it has gone. */
async function cardRow(id: string): Promise<Row | undefined> {
  const [row] = await sql(`select board_id, column_id, number, code, revision, title, description, due_date::text as due_date, status, priority,
                                  label_ids, archived_at from public.board_cards where id = ${lit(id)}`)
  return row
}

/** The latest audit line about a card under one action. */
async function lastLine(cardId: string, action: string): Promise<Row | undefined> {
  const [row] = await sql(`select detail, board_id, actor from public.audit_log
                            where target_kind = 'card' and target_id = ${lit(cardId)} and action = '${action}' order by id desc limit 1`)
  return row
}

const NOT_A_CARD = 'Card not found.'
// An ID: its letter, then eight characters with no 0, O, 1, I or L.
const CARD_CODE = /^C-[2-9A-HJKMNP-Z]{8}$/
const BOARD_CODE = /^B-[2-9A-HJKMNP-Z]{8}$/
const today = new Date().toISOString().slice(0, 10)

beforeAll(async () => {
  // The world's reset takes the boards of an earlier run with it (seed.ts).
  await resetAndSeed()
  await sql(boardsSql())
}, 600_000)

afterAll(async () => {
  await sql(`delete from public.boards where id = any(${idList(BOARDS)})`)
}, 120_000)

// ---------------------------------------------------------------- an id from another board

describe('an id from a board the caller has no sign of', () => {
  let mine = ''

  it('Abby can change the cards of P', async () => {
    mine = await newCard('Mine', P_DONE)
    yes(await read('abby', 'card', { id: mine }))
  })

  it('reads as not there: the board and its card', async () => {
    refused(await read('abby', 'board', { id: R }), 404, 'Board not found.')
    refused(await read('abby', 'card', { id: R_CARD }), 404, NOT_A_CARD)
    refused(await read('abby', 'card_comments', { id: R_CARD, before: new Date().toISOString() }), 404, NOT_A_CARD)
    refused(await read('abby', 'archived_cards', { id: R }), 404, 'Board not found.')
    refused(await read('abby', 'board_people', { id: R }), 404, 'Board not found.')
  })

  it('a card reached by its id is not changed, moved, archived, copied or deleted', async () => {
    refused(await act('abby', 'update_card', { id: R_CARD, title: 'Taken' }), 404, NOT_A_CARD)
    refused(await act('abby', 'move_card', { id: R_CARD, columnId: P_TODO }), 404, NOT_A_CARD)
    refused(await act('abby', 'archive_card', { id: R_CARD, archived: true }), 404, NOT_A_CARD)
    refused(await act('abby', 'copy_card', { id: R_CARD, checklist: true }), 404, NOT_A_CARD)
    refused(await act('abby', 'move_card_to_board', { id: R_CARD, boardId: P }), 404, NOT_A_CARD)
    refused(await act('abby', 'delete_card', { id: R_CARD }), 404, NOT_A_CARD)
    refused(await act('abby', 'mark_comments_read', { cardId: R_CARD }), 404, NOT_A_CARD)
  })

  it('nor is one of her own cards sent to it', async () => {
    refused(await act('abby', 'move_card', { id: mine, columnId: R_TODO }), 400, "That stage is not one of this board's.")
    refused(await act('abby', 'update_card', { id: mine, columnId: R_TODO }), 400, "That stage is not one of this board's.")
    refused(await act('abby', 'move_card_to_board', { id: mine, boardId: R }), 404, 'Board not found.')
    expect((await cardRow(mine))?.column_id).toBe(P_DONE)
  })

  it('a comment reached by its id is not added to, changed, resolved or deleted', async () => {
    refused(await act('abby', 'add_comment', { cardId: R_CARD, body: 'Hello' }), 404, NOT_A_CARD)
    refused(await act('abby', 'update_comment', { id: R_COMMENT, body: 'Changed' }), 404, 'Comment not found.')
    refused(await act('abby', 'resolve_comment', { id: R_COMMENT, resolved: true }), 404, 'Comment not found.')
    refused(await act('abby', 'delete_comment', { id: R_COMMENT }), 404, 'Comment not found.')
    // Nor hung under one of her own cards as the thread a reply joins.
    refused(await act('abby', 'add_comment', { cardId: mine, body: 'Reply', parentId: R_COMMENT }), 400, 'That comment is not on this card.')
  })

  it('a checklist item reached by its id is not added to, ticked, removed or reordered', async () => {
    refused(await act('abby', 'add_check_item', { cardId: R_CARD, text: 'Mine' }), 404, NOT_A_CARD)
    refused(await act('abby', 'update_check_item', { id: R_CHECK, done: true }), 404, 'Checklist item not found.')
    refused(await act('abby', 'remove_check_item', { id: R_CHECK }), 404, 'Checklist item not found.')
    refused(await act('abby', 'order_check_items', { cardId: R_CARD, ids: [R_CHECK] }), 404, NOT_A_CARD)
  })

  it('a file on its card is not taken off, and none is put on', async () => {
    refused(await act('abby', 'attach_files', { cardId: R_CARD, documentIds: [MSA] }), 404, NOT_A_CARD)
    refused(await act('abby', 'detach_file', { cardId: R_CARD, documentId: MSA }), 404, NOT_A_CARD)
  })

  it('and after all of that the hidden board is as it was', async () => {
    const [row] = await sql(`
      select c.title, c.column_id, c.archived_at, c.revision,
             (select m.body from public.board_card_comments m where m.id = ${lit(R_COMMENT)}) as comment,
             (select count(*)::int from public.board_card_comments m where m.card_id = c.id) as comments,
             (select k.done from public.board_card_checks k where k.id = ${lit(R_CHECK)}) as ticked,
             (select count(*)::int from public.board_card_checks k where k.card_id = c.id) as checks,
             (select count(*)::int from public.board_card_files l where l.card_id = c.id) as files,
             (select count(*)::int from public.board_cards x where x.board_id = ${lit(R)}) as cards
        from public.board_cards c where c.id = ${lit(R_CARD)}`)
    expect(row).toEqual({
      title: 'Hidden card', column_id: R_TODO, archived_at: null, revision: 0,
      comment: 'Hidden comment', comments: 1, ticked: false, checks: 1, files: 1, cards: 1,
    })
  })
})

describe('an id from a board the caller can only view, or only comment on', () => {
  let card = ''
  let comment = ''
  let check = ''

  beforeAll(async () => {
    card = await newCard('Looked at', P_DONE)
    comment = String(yes(await act('abby', 'add_comment', { cardId: card, body: "Abby's" })).id)
    check = String(yes(await act('abby', 'add_check_item', { cardId: card, text: 'An item' })).id)
  }, 120_000)

  it('Mia, who views P, reads the card and marks its comments read', async () => {
    const body = yes(await read('mia', 'card', { id: card }))
    expect((body.card as Json).title).toBe('Looked at')
    expect((body.card as Json).canComment).toBe(false)
    yes(await act('mia', 'mark_comments_read', { cardId: card }))
  })

  it('and changes nothing on it', async () => {
    const no = (answer: Answer) => refused(answer, 403, VIEW_ONLY_BOARD)
    no(await act('mia', 'create_card', { boardId: P, columnId: P_TODO, title: 'New' }))
    no(await act('mia', 'update_card', { id: card, title: 'Taken' }))
    no(await act('mia', 'move_card', { id: card, columnId: P_TODO }))
    no(await act('mia', 'archive_card', { id: card, archived: true }))
    no(await act('mia', 'copy_card', { id: card }))
    no(await act('mia', 'move_card_to_board', { id: card, boardId: Q }))
    no(await act('mia', 'add_comment', { cardId: card, body: 'Hello' }))
    no(await act('mia', 'resolve_comment', { id: comment, resolved: true }))
    no(await act('mia', 'add_check_item', { cardId: card, text: 'Mine' }))
    no(await act('mia', 'update_check_item', { id: check, done: true }))
    no(await act('mia', 'remove_check_item', { id: check }))
    no(await act('mia', 'attach_files', { cardId: card, documentIds: [MSA] }))
    no(await act('mia', 'detach_file', { cardId: card, documentId: MSA }))
    refused(await act('mia', 'update_comment', { id: comment, body: 'Changed' }), 403, 'You can only edit your own comments.')
    refused(await act('mia', 'delete_comment', { id: comment }), 403, 'You can only delete your own comments.')
    refused(await act('mia', 'delete_card', { id: card }), 403, MANAGERS_DELETE_CARDS)
    refused(await read('mia', 'board_people', { id: P }), 403, VIEW_ONLY_BOARD)
  })

  it('Max, who comments on P, comments and changes no card', async () => {
    const no = (answer: Answer) => refused(answer, 403, COMMENT_ONLY_BOARD)
    const own = String(yes(await act('max', 'add_comment', { cardId: card, body: "Max's" })).id)
    yes(await act('max', 'update_comment', { id: own, body: "Max's, changed" }))
    yes(await act('max', 'delete_comment', { id: own }))
    no(await act('max', 'update_card', { id: card, title: 'Taken' }))
    no(await act('max', 'move_card', { id: card, columnId: P_TODO }))
    no(await act('max', 'archive_card', { id: card, archived: true }))
    no(await act('max', 'copy_card', { id: card }))
    no(await act('max', 'resolve_comment', { id: comment, resolved: true }))
    no(await act('max', 'update_check_item', { id: check, done: true }))
    no(await act('max', 'attach_files', { cardId: card, documentIds: [MSA] }))
    refused(await act('max', 'delete_card', { id: card }), 403, MANAGERS_DELETE_CARDS)
  })

  it('and the card is as Abby left it', async () => {
    const row = await cardRow(card)
    expect(row?.title).toBe('Looked at')
    expect(row?.column_id).toBe(P_DONE)
    expect(row?.archived_at).toBeNull()
    const [counts] = await sql(`select (select count(*)::int from public.board_card_comments where card_id = ${lit(card)}) as comments,
                                       (select count(*)::int from public.board_card_checks where card_id = ${lit(card)} and not done) as unticked`)
    expect(counts).toEqual({ comments: 1, unticked: 1 })
  })
})

// ---------------------------------------------------------------- a move's order

describe('where a moved card ends up', () => {
  const ids: Record<string, string> = {}
  const move = (title: string, columnId: string, index?: number) => act('abby', 'move_card', { id: ids[title], columnId, ...(index === undefined ? {} : { index }) })

  it('new cards go to the end of their column', async () => {
    for (const title of ['A', 'B', 'C', 'D']) ids[title] = await newCard(title)
    expect(await titles(P_TODO)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('index is its place among the others; none, or one past the end, is the end', async () => {
    yes(await move('D', P_TODO, 0))
    expect(await titles(P_TODO)).toEqual(['D', 'A', 'B', 'C'])
    yes(await move('A', P_TODO, 2))
    expect(await titles(P_TODO)).toEqual(['D', 'B', 'A', 'C'])
    yes(await move('D', P_TODO))
    expect(await titles(P_TODO)).toEqual(['B', 'A', 'C', 'D'])
    yes(await move('B', P_TODO, 99))
    expect(await titles(P_TODO)).toEqual(['A', 'C', 'D', 'B'])
  })

  it('a new card can say where it goes', async () => {
    ids.E = await newCard('E', P_TODO, { index: 1 })
    expect(await titles(P_TODO)).toEqual(['A', 'E', 'C', 'D', 'B'])
  })

  it('a new place in the same column leaves the revision; another column raises it', async () => {
    expect((await cardRow(ids.A))?.revision).toBe(0)
    const before = await titles(P_DONE)
    yes(await move('A', P_DONE, 0))
    expect(await titles(P_DONE)).toEqual(['A', ...before])
    expect(await titles(P_TODO)).toEqual(['E', 'C', 'D', 'B'])
    expect((await cardRow(ids.A))?.revision).toBe(1)
    // Reaching the Done stage made it Completed, in the same call, and the line says so.
    expect((await lastLine(ids.A, 'card_moved'))?.detail).toBe('From "To Do" to "Done"; status completed (was not_started)')
    expect((await cardRow(ids.A))?.status).toBe('completed')
  })

  it('a save made against an older revision is refused', async () => {
    refused(await act('abby', 'update_card', { id: ids.A, title: 'A again', revision: 0 }), 409, 'Someone changed this card. Read it again.')
    yes(await act('abby', 'update_card', { id: ids.A, title: 'A again', revision: 1 }))
    expect((await cardRow(ids.A))?.title).toBe('A again')
  })

  // ---------------------------------------------------------------- a column whose limit holds

  it('a column whose limit holds takes cards up to it and no more, however they come', async () => {
    const full = '"Doing" holds at most 2 cards.'
    yes(await move('E', P_DOING))
    yes(await move('C', P_DOING))
    refused(await move('D', P_DOING), 409, full)
    refused(await act('abby', 'update_card', { id: ids.D, columnId: P_DOING }), 409, full)
    refused(await act('abby', 'create_card', { boardId: P, columnId: P_DOING, title: 'F' }), 409, full)
    refused(await act('abby', 'copy_card', { id: ids.E }), 409, full)
    expect(await titles(P_DOING)).toEqual(['E', 'C'])
    expect(await titles(P_TODO)).toEqual(['D', 'B'])
  })

  it('but a card already in it can change its place', async () => {
    yes(await move('C', P_DOING, 0))
    expect(await titles(P_DOING)).toEqual(['C', 'E'])
  })
})

// ---------------------------------------------------------------- threads of comments

describe('threads of comments', () => {
  let card = ''
  let first = ''
  let reply = ''

  it('a reply joins the thread of the comment it answers, and so does a reply to a reply', async () => {
    card = await newCard('Talked about', P_DONE)
    first = String(yes(await act('max', 'add_comment', { cardId: card, body: 'First' })).id)
    reply = String(yes(await act('abby', 'add_comment', { cardId: card, body: 'Reply', parentId: first })).id)
    const deeper = String(yes(await act('max', 'add_comment', { cardId: card, body: 'Reply to the reply', parentId: reply })).id)
    const [row] = await sql(`select parent_id from public.board_card_comments where id = ${lit(deeper)}`)
    expect(row.parent_id).toBe(first)
    expect((await lastLine(card, 'card_commented'))?.detail).toBe('Reply')
  })

  it('only the first comment of a thread is resolved, and by someone who may change cards', async () => {
    refused(await act('max', 'resolve_comment', { id: first, resolved: true }), 403, COMMENT_ONLY_BOARD)
    refused(await act('abby', 'resolve_comment', { id: reply, resolved: true }), 400, 'Only the first comment of a thread can be resolved.')
    yes(await act('abby', 'resolve_comment', { id: first, resolved: true }))
  })

  it('a resolved thread takes no reply and no edit until it is reopened', async () => {
    refused(await act('max', 'add_comment', { cardId: card, body: 'Late', parentId: first }), 409, 'Reopen this comment before replying.')
    refused(await act('abby', 'update_comment', { id: reply, body: 'Changed' }), 409, 'Reopen this comment before changing it.')
    refused(await act('max', 'update_comment', { id: first, body: 'Changed' }), 409, 'Reopen this comment before changing it.')
    yes(await act('abby', 'resolve_comment', { id: first, resolved: false }))
  })

  it("a comment is edited by its author alone, and the log says it was, not what it says", async () => {
    refused(await act('max', 'update_comment', { id: reply, body: 'Changed' }), 403, 'You can only edit your own comments.')
    yes(await act('abby', 'update_comment', { id: reply, body: 'Reply, changed' }))
    expect((await lastLine(card, 'card_comment_edited'))?.detail).toBe('Reply edited')
    yes(await act('max', 'update_comment', { id: first, body: 'First, changed', mentionIds: [personId('abby')] }))
    expect((await lastLine(card, 'card_comment_edited'))?.detail).toBe('Comment edited; mentions changed')
  })

  it('a first comment takes its replies with it when it is deleted, by its author or a manager', async () => {
    refused(await act('abby', 'delete_comment', { id: first }), 403, 'You can only delete your own comments.')
    yes(await act('max', 'delete_comment', { id: first }))
    const [row] = await sql(`select count(*)::int as left from public.board_card_comments where card_id = ${lit(card)}`)
    expect(row.left).toBe(0)
    const again = String(yes(await act('max', 'add_comment', { cardId: card, body: 'Again' })).id)
    yes(await act('tara', 'delete_comment', { id: again }))
  })

  it('a card takes 150 comments, replies included, and no more', async () => {
    const thread = String(yes(await act('abby', 'add_comment', { cardId: card, body: 'One' })).id)
    await sql(`insert into public.board_card_comments (card_id, author, body)
               select ${lit(card)}, ${who('gail')}, 'Comment ' || g from generate_series(1, 148) g`)
    yes(await act('max', 'add_comment', { cardId: card, body: 'The last one', parentId: thread }))
    refused(await act('max', 'add_comment', { cardId: card, body: 'One too many' }), 409, 'A card can have at most 150 comments.')
    refused(await act('abby', 'add_comment', { cardId: card, body: 'A reply too many', parentId: thread }), 409, 'A card can have at most 150 comments.')
    const [row] = await sql(`select count(*)::int as held from public.board_card_comments where card_id = ${lit(card)}`)
    expect(row.held).toBe(150)
  })
})

// ---------------------------------------------------------------- deleting, copying, moving to another board

describe('deleting a card', () => {
  let card = ''

  it('is for whoever manages the board; someone who edits archives it instead', async () => {
    card = await newCard('Unwanted', P_DONE)
    refused(await act('abby', 'delete_card', { id: card }), 403, MANAGERS_DELETE_CARDS)
    expect(await cardRow(card)).toBeDefined()
    yes(await act('abby', 'archive_card', { id: card, archived: true }))
    expect((await cardRow(card))?.archived_at).not.toBeNull()
  })

  it('an archived card is not changed, copied or moved until it is restored', async () => {
    refused(await act('abby', 'update_card', { id: card, title: 'Changed' }), 409, ARCHIVED_CARD)
    refused(await act('abby', 'copy_card', { id: card }), 409, ARCHIVED_CARD)
    refused(await act('abby', 'move_card_to_board', { id: card, boardId: Q }), 409, ARCHIVED_CARD)
    refused(await act('abby', 'delete_card', { id: card }), 403, MANAGERS_DELETE_CARDS)
  })

  it("the team's admin deletes it, archived or not, and the log has the line", async () => {
    yes(await act('tara', 'delete_card', { id: card }))
    expect(await cardRow(card)).toBeUndefined()
    const [line] = await sql(`select actor from public.audit_log where target_kind = 'card' and target_id = ${lit(card)} and action = 'card_deleted'`)
    expect(line.actor).toBe(personId('tara'))
  })
})

describe('copying a card and moving one to another board', () => {
  let card = ''
  let copy = ''
  let bare = ''
  let number = 0
  let code = ''

  beforeAll(async () => {
    card = await newCard('Kay', P_TODO, {
      description: 'What it is about', dueDate: '2099-03-01', labelIds: [P_LABEL], priority: 'urgent', status: 'in_progress',
      assignees: [{ id: personId('mia') }, { id: personId('max'), role: 'informed' }],
      checklist: [{ text: 'One', assigneeId: personId('mia') }, { text: 'Two' }],
    })
    yes(await act('abby', 'add_comment', { cardId: card, body: 'Stays with the original' }))
    // One item is ticked, and Ben, who has no sign of P, is on the card and on an item: as someone is who was
    // taken off the board after they were put on a card.
    await sql(`
      update public.board_card_checks set done = true where card_id = ${lit(card)} and text = 'One';
      update public.board_card_checks set assignee = ${who('ben')} where card_id = ${lit(card)} and text = 'Two';
      insert into public.board_card_assignees (card_id, profile_id, role) values (${lit(card)}, ${who('ben')}, 'responsible');
    `)
    number = Number((await cardRow(card))?.number)
    code = String((await cardRow(card))?.code)
  }, 120_000)

  it('the log names who a new card was given to', async () => {
    expect((await lastLine(card, 'card_created'))?.detail).toBe(`In "To Do", for ${person('max').name} and ${person('mia').name}, 2 checklist items`)
  })

  it('a copy sits straight after the original, with its details and a number of its own', async () => {
    const body = yes(await act('abby', 'copy_card', { id: card, checklist: true }))
    expect(body.message).toBe('Card copied.')
    copy = String(body.id)
    const row = await cardRow(copy)
    expect(row).toMatchObject({
      board_id: P, column_id: P_TODO, title: 'Copy of Kay', description: 'What it is about', due_date: '2099-03-01',
      status: 'not_started', priority: 'urgent', label_ids: [P_LABEL], revision: 0, number: number + 1,
    })
    const order = await titles(P_TODO)
    expect(order[order.indexOf('Kay') + 1]).toBe('Copy of Kay')
  })

  it('with the people who still see the board, the checklist unticked, and no comments or files', async () => {
    const [row] = await sql(`
      select (select coalesce(json_agg(json_build_object('id', a.profile_id, 'role', a.role, 'by', a.added_by) order by a.profile_id), '[]'::json)
                from public.board_card_assignees a where a.card_id = ${lit(copy)}) as people,
             (select coalesce(json_agg(json_build_object('text', k.text, 'done', k.done, 'assignee', k.assignee) order by k.pos), '[]'::json)
                from public.board_card_checks k where k.card_id = ${lit(copy)}) as checks,
             (select count(*)::int from public.board_card_comments m where m.card_id = ${lit(copy)}) as comments,
             (select count(*)::int from public.board_card_files l where l.card_id = ${lit(copy)}) as files`)
    const abby = personId('abby')
    const people = [{ id: personId('mia'), role: 'responsible', by: abby }, { id: personId('max'), role: 'informed', by: abby }]
    expect(row.people).toEqual(people.sort((a, b) => a.id.localeCompare(b.id)))
    expect(row.checks).toEqual([{ text: 'One', done: false, assignee: personId('mia') }, { text: 'Two', done: false, assignee: null }])
    expect(row.comments).toBe(0)
    expect(row.files).toBe(0)
    expect((await lastLine(copy, 'card_created'))?.detail)
      .toBe(`Copy of card ${number} (${code}), in "To Do", for ${person('max').name} and ${person('mia').name}, 2 checklist items`)
  })

  it('without its checklist unless that is asked for', async () => {
    bare = String(yes(await act('abby', 'copy_card', { id: card })).id)
    const [row] = await sql(`select count(*)::int as checks from public.board_card_checks where card_id = ${lit(bare)}`)
    expect(row.checks).toBe(0)
    // Straight after the original again, so ahead of the first copy.
    const order = await titles(P_TODO)
    expect(order.slice(order.indexOf('Kay'), order.indexOf('Kay') + 3)).toEqual(['Kay', 'Copy of Kay', 'Copy of Kay'])
    expect((await cardRow(bare))?.number).toBe(number + 2)
  })

  it('a card moves only to a board of the same team that the caller can change', async () => {
    refused(await act('abby', 'move_card_to_board', { id: card, boardId: P }), 400, 'This card is already on that board.')
    refused(await act('abby', 'move_card_to_board', { id: card, boardId: S }), 400, 'A card can only be moved to a board of the same team.')
    refused(await act('abby', 'move_card_to_board', { id: card, boardId: R }), 404, 'Board not found.')
    refused(await act('abby', 'move_card_to_board', { id: card, boardId: Q, columnId: P_TODO }), 400, "That stage is not one of this board's.")
    // Mia changes the cards of Q but only views P; Max comments on P and has no sign of Q.
    refused(await act('mia', 'move_card_to_board', { id: card, boardId: Q }), 403, VIEW_ONLY_BOARD)
    refused(await act('max', 'move_card_to_board', { id: card, boardId: Q }), 403, COMMENT_ONLY_BOARD)
    expect((await cardRow(card))?.board_id).toBe(P)
  })

  it('it goes to the end of the first column with what is its own, and leaves behind what was the old board\'s', async () => {
    const before = await cardRow(card)
    const body = yes(await act('abby', 'move_card_to_board', { id: card, boardId: Q }))
    expect(body.message).toBe('Card moved to "Access test: Second".')
    const row = await cardRow(card)
    expect(row).toMatchObject({
      board_id: Q, column_id: Q_INBOX, number: 1, title: 'Kay', description: 'What it is about', due_date: '2099-03-01',
      status: 'in_progress', priority: 'urgent', label_ids: [], revision: Number(before?.revision) + 1,
      // Its number is the new board's; its ID is its own.
      code,
    })
    const [kept] = await sql(`
      select (select coalesce(json_agg(a.profile_id order by a.profile_id), '[]'::json) from public.board_card_assignees a where a.card_id = ${lit(card)}) as people,
             (select coalesce(json_agg(json_build_object('text', k.text, 'done', k.done, 'assignee', k.assignee) order by k.pos), '[]'::json)
                from public.board_card_checks k where k.card_id = ${lit(card)}) as checks,
             (select count(*)::int from public.board_card_comments m where m.card_id = ${lit(card)}) as comments`)
    // Mia sees Q. Max and Ben do not.
    expect(kept.people).toEqual([personId('mia')])
    expect(kept.checks).toEqual([{ text: 'One', done: true, assignee: personId('mia') }, { text: 'Two', done: false, assignee: null }])
    expect(kept.comments).toBe(1)
    const line = await lastLine(card, 'card_moved_board')
    expect(line?.detail).toBe('From "Access test: Actions" to "Access test: Second"')
    expect(line?.board_id).toBe(Q)
  })

  it('Mia, who changes the cards of Q, cannot send it to P, which she only views', async () => {
    refused(await act('mia', 'move_card_to_board', { id: card, boardId: P }), 403, VIEW_ONLY_BOARD)
  })

  it("the new board's held limit applies, and a refused card stays where it was", async () => {
    yes(await act('abby', 'move_card_to_board', { id: copy, boardId: Q, columnId: Q_HELD }))
    expect((await cardRow(copy))?.number).toBe(2)
    refused(await act('abby', 'move_card_to_board', { id: bare, boardId: Q, columnId: Q_HELD }), 409, '"Held" holds at most 1 card.')
    expect(await cardRow(bare)).toMatchObject({ board_id: P, column_id: P_TODO, number: number + 2 })
  })
})

// ---------------------------------------------------------------- what is new for someone

describe('what is new for someone', () => {
  let since = ''
  let card = ''

  it('nothing without a time to ask from, and the time to ask from next', async () => {
    const body = yes(await read('mia', 'card_news', { today }))
    expect(body.items).toEqual([])
    expect(String(body.nowUtc)).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/)
    expect(yes(await read('mia', 'card_news', { since: 'yesterday', today })).items).toEqual([])
    since = String(body.nowUtc)
  })

  it('a card she was put on, a comment that mentions her and an item given to her, by someone else', async () => {
    card = await newCard('For Mia', P_TODO, { dueDate: today, assignees: [{ id: personId('mia') }], checklist: [{ text: 'Hers', assigneeId: personId('mia') }] })
    yes(await act('abby', 'add_comment', { cardId: card, body: 'Mia, look', mentionIds: [personId('mia')] }))
    // What she does herself is not news to her: Kay is on Q now, where she changes cards.
    const kay = (await sql(`select id from public.board_cards where board_id = ${lit(Q)} and title = 'Kay'`))[0].id as string
    yes(await act('mia', 'add_check_item', { cardId: kay, text: 'My own', assigneeId: personId('mia') }))
    // Nor is anything on a board she has no sign of, whoever put her there.
    await sql(`insert into public.board_card_assignees (card_id, profile_id, role, added_by) values (${lit(R_CARD)}, ${who('mia')}, 'responsible', ${who('gail')});
               update public.board_cards set due_date = current_date where id = ${lit(R_CARD)};`)
    const body = yes(await read('mia', 'card_news', { since, today }))
    const items = body.items as Json[]
    expect(items.map((i) => i.kind).sort()).toEqual(['assigned', 'check_assigned', 'mentioned'])
    for (const one of items) {
      expect(one).toMatchObject({ cardId: card, boardId: P, teamId: teamId('A'), title: 'For Mia', boardName: 'Access test: Actions', byDisplayName: person('abby').name })
      expect(typeof one.number).toBe('number')
      expect(one.code).toMatch(CARD_CODE)
      expect(Number.isNaN(Date.parse(String(one.atUtc)))).toBe(false)
    }
    // Newest first.
    const times = items.map((i) => Date.parse(String(i.atUtc)))
    expect(times).toEqual([...times].sort((a, b) => b - a))
    const due = body.due as Json[]
    expect(due.map((d) => d.cardId)).toContain(card)
    expect(due.map((d) => d.cardId)).not.toContain(R_CARD)
    expect(due.find((d) => d.cardId === card)?.code).toMatch(CARD_CODE)
    expect(due.find((d) => d.cardId === card)).toMatchObject({ boardId: P, teamId: teamId('A'), title: 'For Mia', boardName: 'Access test: Actions', dueDate: today })
    since = String(body.nowUtc)
  })

  it('and nothing twice', async () => {
    const body = yes(await read('mia', 'card_news', { since, today }))
    expect(body.items).toEqual([])
    // Still due, for as long as it is.
    expect((body.due as Json[]).map((d) => d.cardId)).toContain(card)
  })

  it('a card in the Done column, or archived, is not due', async () => {
    yes(await act('abby', 'move_card', { id: card, columnId: P_DONE }))
    expect((yes(await read('mia', 'card_news', { since, today })).due as Json[]).map((d) => d.cardId)).not.toContain(card)
    yes(await act('abby', 'move_card', { id: card, columnId: P_TODO }))
    yes(await act('abby', 'archive_card', { id: card, archived: true }))
    expect((yes(await read('mia', 'card_news', { since, today })).due as Json[]).map((d) => d.cardId)).not.toContain(card)
  })
})

// ---------------------------------------------------------------- the ID of a card and of a board

describe('the ID of a card and of a board', () => {
  let card = ''
  let code = ''
  let board = ''

  it('a new card is given one, sent back with its id and on every read of it', async () => {
    const made = yes(await act('abby', 'create_card', { boardId: P, columnId: P_TODO, title: 'Coded' }))
    card = String(made.id)
    code = String(made.code)
    expect(code).toMatch(CARD_CODE)
    expect((await cardRow(card))?.code).toBe(code)
    expect((yes(await read('abby', 'card', { id: card })).card as Json).code).toBe(code)
    const shown = yes(await read('abby', 'board', { id: P })).board as Json
    expect(shown.code).toMatch(BOARD_CODE)
    expect((shown.cards as Json[]).find((c) => c.id === card)?.code).toBe(code)
    // A card put in by hand, with no code named, has one too.
    expect((await cardRow(R_CARD))?.code).toMatch(CARD_CODE)
  })

  it('a copy has one of its own', async () => {
    const copy = yes(await act('abby', 'copy_card', { id: card }))
    expect(copy.code).toMatch(CARD_CODE)
    expect(copy.code).not.toBe(code)
    expect((await cardRow(String(copy.id)))?.code).toBe(copy.code)
  })

  it('it is never changed, on a card or on a board', async () => {
    const [before] = await sql(`select code from public.boards where id = ${lit(P)}`)
    await sql(`update public.board_cards set code = 'C-22222222' where id = ${lit(card)};
               update public.boards set code = 'B-22222222' where id = ${lit(P)};`)
    expect((await cardRow(card))?.code).toBe(code)
    expect((await sql(`select code from public.boards where id = ${lit(P)}`))[0].code).toBe(before.code)
    // Nor by a save, or by a move to another board.
    yes(await act('abby', 'update_card', { id: card, title: 'Coded still' }))
    yes(await act('abby', 'move_card_to_board', { id: card, boardId: Q }))
    expect((await cardRow(card))?.code).toBe(code)
  })

  it('the search finds a card by its ID, whole or in part, in any case, with C- or without', async () => {
    const found = async (q: string) => (yes(await read('abby', 'search_cards', { teamId: teamId('A'), q })).cards as Json[]).map((c) => c.id)
    expect(await found(code)).toContain(card)
    expect(await found(code.toLowerCase())).toContain(card)
    expect(await found(code.slice(0, 5))).toContain(card)
    expect(await found(code.slice(2))).toContain(card)
    expect(await found(code.slice(4, 8).toLowerCase())).toContain(card)
    const [face] = (yes(await read('abby', 'search_cards', { teamId: teamId('A'), q: code })).cards as Json[]).filter((c) => c.id === card)
    expect(face.code).toBe(code)
    // Never a card on a board she has no sign of.
    expect(await found(String((await cardRow(R_CARD))?.code))).not.toContain(R_CARD)
  })

  it('a new board is given one, and so is a copy of it', async () => {
    const made = yes(await act('tara', 'create_board', { teamId: teamId('A'), name: 'Access test: Coded' }))
    board = String(made.id)
    BOARDS.push(board)
    expect(made.code).toMatch(BOARD_CODE)
    const copy = yes(await act('tara', 'create_board', { teamId: teamId('A'), name: 'Access test: Coded copy', copyOf: board }))
    BOARDS.push(String(copy.id))
    expect(copy.code).toMatch(BOARD_CODE)
    expect(copy.code).not.toBe(made.code)
    const listed = yes(await read('tara', 'boards', { teamId: teamId('A') })).boards as Json[]
    expect(listed.find((b) => b.id === board)?.code).toBe(made.code)
    expect(listed.find((b) => b.id === copy.id)?.code).toBe(copy.code)
  })

  it('one started empty has no stages and no labels until they are added', async () => {
    const made = yes(await act('tara', 'create_board', { teamId: teamId('A'), name: 'Access test: Empty', empty: true }))
    BOARDS.push(String(made.id))
    const opened = yes(await read('tara', 'board', { id: String(made.id) })).board as Json
    expect(opened.columns).toEqual([])
    expect(opened.labels).toEqual([])
    yes(await act('tara', 'save_board_columns', { id: made.id, columns: [{ name: 'First' }] }))
  })
})

// ---------------------------------------------------------------- removing a column

describe('removing a column', () => {
  it('writes a line for each card it moves', async () => {
    const cards = await sql(`select id from public.board_cards where column_id = ${lit(P_DOING)} order by pos, id`)
    expect(cards.length).toBe(2)
    const columns = [{ id: P_TODO, name: 'To Do' }, { id: P_DONE, name: 'Done', done: true }]
    yes(await act('tara', 'save_board_columns', { id: P, columns, moveCardsTo: { [P_DOING]: P_TODO } }))
    for (const card of cards) {
      const line = await lastLine(String(card.id), 'card_moved')
      expect(line?.detail).toBe('From "Doing" to "To Do"')
      expect(line?.actor).toBe(personId('tara'))
      expect((await cardRow(String(card.id)))?.column_id).toBe(P_TODO)
    }
  })
})
