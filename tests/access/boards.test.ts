// Who may see and change which board, proved against the database of the test project. The boards sit on
// the same small world as the files (world.ts): its people, teams, clients and engagements. The table
// below is written from the rules in CLAUDE.md, not from what the database answers. Run with
// `npm run test:access`.
//
//   M  manages it        E  may change its cards      C  may comment
//   V  view only         -  no sign of it
//
// The rules, in short. Global admins and the admins of a board's team manage it. Anyone else gets the most
// the board's list gives them, by name or through a team or a group; being in the board's team gives
// nothing by itself. Over all of that: a board that belongs to a client or an engagement is not there for
// someone who does not see that client or engagement on the Documents page, whatever the list says.

import { beforeAll, describe, expect, it } from 'vitest'
import { reaches, type BoardLevel } from '../../supabase/functions/_shared/boards.ts'
import { askBoards, homeSeers, type BoardAnswers } from './board-adapter.ts'
import { lit, sql } from './db.ts'
import { COLUMNS, expected } from './expectations.ts'
import { resetAndSeed } from './seed.ts'
import { PERSON_KEYS, item, otherId, personId, teamId, type PersonKey, type TeamKey } from './world.ts'

interface Entry {
  to: PersonKey | `team ${TeamKey}` | 'group G1'
  can: 'view' | 'comment' | 'edit'
}

interface BoardSpec {
  n: number
  name: string
  team: TeamKey
  /** The client or engagement it belongs to, by its key in the world. */
  client?: string
  engagement?: string
  entries: Entry[]
  /** Files linked to its one card, by key. */
  files?: string[]
}

// One group, the organisation's own. Owen is in it.
const GROUP = otherId('9', 1)

const BOARDS: Record<string, BoardSpec> = {
  // Belongs to nothing. Abby is named Can edit and reaches it through team B too: the most wins.
  BX: {
    n: 1, name: 'Plain', team: 'A', files: ['salary', 'msa'],
    entries: [{ to: 'mia', can: 'view' }, { to: 'max', can: 'comment' }, { to: 'abby', can: 'edit' }, { to: 'team B', can: 'view' }, { to: 'group G1', can: 'comment' }],
  },
  // A second board of the same team that the people on BX are not on.
  BY: { n: 2, name: 'Other', team: 'A', entries: [{ to: 'ben', can: 'edit' }] },
  // Belongs to a locked client. All of team A is on its list, and Nora by name, but only Mia and Lee see the client.
  BC: { n: 3, name: 'Locked client', team: 'A', client: 'A2', entries: [{ to: 'team A', can: 'view' }, { to: 'nora', can: 'edit' }, { to: 'lee', can: 'comment' }] },
  // Belongs to a locked engagement of an open client. Nora sees the client (it is shared with her) but not the engagement.
  BE: { n: 4, name: 'Locked engagement', team: 'A', client: 'A1', engagement: 'E2', entries: [{ to: 'max', can: 'edit' }, { to: 'mia', can: 'edit' }, { to: 'nora', can: 'view' }] },
  // Team B's board, open to team A to comment. Ben is in team B, which by itself gives nothing.
  BB: { n: 5, name: 'Beta', team: 'B', entries: [{ to: 'team A', can: 'comment' }] },
}

//                 gail tara mia  max  abby ben  nora lee  owen
const LEVELS: Record<string, string> = {
  BX:             'M    M    V    C    E    V    -    -    C',
  BY:             'M    M    -    -    -    E    -    -    -',
  // Max, Abby and Owen are on the list through team A, and Nora by name with Can edit: none of them sees the client.
  BC:             'M    M    V    -    -    -    -    C    -',
  // Mia is named Can edit but the engagement is locked to her. Max is added to it, so his line counts.
  BE:             'M    M    -    E    -    -    -    -    -',
  // Tara is an admin of team A, not of team B: she is a member like the rest.
  BB:             'M    C    C    C    C    -    -    -    C',
}

const CODES: Record<string, BoardLevel> = { M: 'manage', E: 'edit', C: 'comment', V: 'view', '-': 'none' }
const want = (board: string, who: PersonKey): BoardLevel => CODES[LEVELS[board].trim().split(/\s+/)[COLUMNS.indexOf(who)]]

const boardId = (key: string) => otherId('a', BOARDS[key].n)
const columnId = (key: string) => otherId('b', BOARDS[key].n)
const cardId = (key: string) => otherId('c', BOARDS[key].n)
const commentId = (key: string) => otherId('d', BOARDS[key].n)
const checkId = (key: string) => otherId('e', BOARDS[key].n)
const KEYS = Object.keys(BOARDS)

function boardsSql(): string {
  const text = (value: string) => `'${value.replaceAll("'", "''")}'`
  const gail = lit(personId('gail'))
  const one = (key: string) => {
    const b = BOARDS[key]
    const access = b.entries.map((e) => {
      const [kind, id] = e.to === 'group G1' ? ['group', GROUP] : e.to.startsWith('team ') ? ['team', teamId(e.to.slice(5) as TeamKey)] : ['person', personId(e.to as PersonKey)]
      return `(${lit(boardId(key))}, '${kind}', ${lit(id)}, ${e.can === 'edit'}, ${e.can !== 'view'})`
    })
    const links = (b.files ?? []).map((file) => `(${lit(cardId(key))}, ${lit(item(file).id)}, ${gail})`)
    return `
      insert into public.boards (id, team_id, name, client_id, engagement_id, created_by)
        values (${lit(boardId(key))}, ${lit(teamId(b.team))}, ${text(`Access test: ${b.name}`)}, ${b.client ? lit(item(b.client).id) : 'null'}, ${b.engagement ? lit(item(b.engagement).id) : 'null'}, ${gail});
      insert into public.board_columns (id, board_id, name, pos) values (${lit(columnId(key))}, ${lit(boardId(key))}, 'To Do', 0);
      insert into public.board_cards (id, board_id, column_id, pos, number, title, created_by)
        values (${lit(cardId(key))}, ${lit(boardId(key))}, ${lit(columnId(key))}, 1024, 1, ${text(`Card on ${b.name}`)}, ${gail});
      insert into public.board_card_comments (id, card_id, author, body) values (${lit(commentId(key))}, ${lit(cardId(key))}, ${gail}, 'A comment');
      insert into public.board_card_checks (id, card_id, text, pos) values (${lit(checkId(key))}, ${lit(cardId(key))}, 'An item', 0);
      insert into public.board_access (board_id, principal_kind, principal_id, can_edit, can_comment) values ${access.join(', ')};
      ${links.length ? `insert into public.board_card_files (card_id, file_id, added_by) values ${links.join(', ')};` : ''}`
  }
  return `
    insert into public.approver_groups (id, organisation_id, name)
      values (${lit(GROUP)}, (select id from public.organisations order by created_at limit 1), 'Access test: group');
    insert into public.approver_group_members (group_id, profile_id) values (${lit(GROUP)}, ${lit(personId('owen'))});
    ${KEYS.map(one).join('\n')}
  `
}

const answers = new Map<PersonKey, BoardAnswers>()
const of = (who: PersonKey) => answers.get(who)!
const level = (who: PersonKey, board: string) => of(who).levels.get(boardId(board)) ?? 'none'

beforeAll(async () => {
  // The world's reset takes the boards and the group of an earlier run with it (seed.ts).
  await resetAndSeed()
  await sql(boardsSql())
  // One at a time: the Management API allows only a few calls at once.
  for (const who of PERSON_KEYS) answers.set(who, await askBoards(personId(who), KEYS.map(boardId)))
}, 600_000)

describe.each(COLUMNS)('%s on the boards', (who) => {
  for (const key of KEYS) {
    it(`board ${key} (${BOARDS[key].name}): ${want(key, who)}`, () => {
      expect(level(who, key)).toBe(want(key, who))
    })
  }

  // The function finds a card, a comment or a checklist item by its id, then reads the board it is on with
  // the caller's level. So an id from a board they can't see answers as not there, whatever else they see.
  it('a card, a comment, a checklist item and a file link each answer by the board they are on', () => {
    for (const key of KEYS) {
      const through = [
        of(who).boardOfCard.get(cardId(key)),
        of(who).boardOfComment.get(commentId(key)),
        of(who).boardOfCheck.get(checkId(key)),
        ...(BOARDS[key].files ?? []).map((file) => of(who).boardOfLink.get(`${cardId(key)}/${item(file).id}`)),
      ]
      for (const board of through) {
        expect(board).toBe(boardId(key))
        expect(of(who).levels.get(board!) ?? 'none').toBe(want(key, who))
      }
    }
  })

  it('is shown a file on a card only if the Documents page would show it', () => {
    for (const key of KEYS) {
      for (const file of BOARDS[key].files ?? []) {
        expect(of(who).files.has(item(file).id)).toBe(expected(file, who).sees)
      }
    }
  })
})

describe('what each level may do', () => {
  // What each request needs, as its handler asks for it.
  const NEEDS: Record<string, BoardLevel> = {
    'read a board or a card': 'view',
    'mark comments read': 'view',
    'list who a card can be given to': 'comment',
    'add a comment': 'comment',
    'resolve a comment': 'edit',
    'change, move or archive a card': 'edit',
    'attach a file': 'edit',
    'set up, archive or delete the board': 'manage',
  }
  const may = (who: PersonKey, board: string, what: string) => reaches(level(who, board), NEEDS[what])

  it('a viewer reads and no more', () => {
    expect(may('mia', 'BX', 'read a board or a card')).toBe(true)
    expect(may('mia', 'BX', 'mark comments read')).toBe(true)
    expect(may('mia', 'BX', 'add a comment')).toBe(false)
    expect(may('mia', 'BX', 'list who a card can be given to')).toBe(false)
  })
  it('someone who may comment comments, and changes no card', () => {
    for (const who of ['max', 'owen'] as const) {
      expect(may(who, 'BX', 'add a comment')).toBe(true)
      expect(may(who, 'BX', 'list who a card can be given to')).toBe(true)
      expect(may(who, 'BX', 'resolve a comment')).toBe(false)
      expect(may(who, 'BX', 'change, move or archive a card')).toBe(false)
      expect(may(who, 'BX', 'attach a file')).toBe(false)
    }
  })
  it('someone who may edit changes cards, and never the board', () => {
    expect(may('abby', 'BX', 'change, move or archive a card')).toBe(true)
    expect(may('abby', 'BX', 'resolve a comment')).toBe(true)
    expect(may('abby', 'BX', 'set up, archive or delete the board')).toBe(false)
  })
  it("only global admins and the team's admins manage a board, whatever its list says", () => {
    for (const key of KEYS) {
      const managers = COLUMNS.filter((who) => may(who, key, 'set up, archive or delete the board'))
      expect(managers).toEqual(BOARDS[key].team === 'A' ? ['gail', 'tara'] : ['gail'])
    }
  })
})

describe('a board follows its client or engagement', () => {
  it('is not there for someone on its list who does not see the client', () => {
    // On the list through team A, and by name with Can edit.
    for (const who of ['max', 'abby', 'owen', 'nora'] as const) {
      expect(expected('A2', who).sees).toBe(false)
      expect(level(who, 'BC')).toBe('none')
    }
  })
  it('is there, at the level the list gives, for someone who sees the client', () => {
    expect(level('mia', 'BC')).toBe('view')
    expect(level('lee', 'BC')).toBe('comment')
  })
  it('goes by the engagement, not the client, when it has one', () => {
    // Nora sees the client and is on the list, but the engagement is locked to her.
    expect(expected('A1', 'nora').sees).toBe(true)
    expect(expected('E2', 'nora').sees).toBe(false)
    expect(level('nora', 'BE')).toBe('none')
    expect(level('mia', 'BE')).toBe('none')
    expect(level('max', 'BE')).toBe('edit')
  })
  it("leaves the admins of the board's team managing it: they see every client of the team", () => {
    for (const key of ['BC', 'BE']) {
      expect(level('gail', key)).toBe('manage')
      expect(level('tara', key)).toBe('manage')
    }
  })
  it('says the same of who a card can be given to', async () => {
    const everyone = PERSON_KEYS.map(personId)
    const client = await homeSeers(item('A2').id, null, everyone)
    const engagement = await homeSeers(item('A1').id, item('E2').id, everyone)
    for (const who of COLUMNS) {
      expect(client.has(personId(who))).toBe(expected('A2', who).sees)
      expect(engagement.has(personId(who))).toBe(expected('E2', who).sees)
    }
    // Dan is disabled: he sees no client, so no card of such a board can be given to him.
    expect(client.has(personId('dan'))).toBe(false)
  })
})

describe('someone who is disabled', () => {
  it('has no sign of any board, an Administrator in the team included', () => {
    for (const key of KEYS) expect(level('dan', key)).toBe('none')
  })
})
