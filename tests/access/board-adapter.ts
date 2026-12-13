// How the database is asked about boards. Who may do what on a board is worked out by the function, not by
// SQL: it reads the caller's teams and groups, the board's list and the clients and engagements the caller
// sees (clients_for, engagements_for), and settles the level with boardLevel and homeSeen (boards.ts).
// This file reads the same facts from the database and settles them with the same two rules, so the tests
// prove the rules against real rows. The people here can't sign in, so the function itself is never called:
// what its handlers do with a level is theirs to get right.

import { boardLevel, homeSeen, type AccessEntry, type BoardLevel } from '../../supabase/functions/_shared/boards.ts'
import { idList, lit, sql } from './db.ts'

type Json = Record<string, unknown>

/** How one person stands to the boards asked about, and to what hangs off their cards. */
export interface BoardAnswers {
  /** Their level on each board, by board id. */
  levels: Map<string, BoardLevel>
  /** The board each card, comment and checklist item is on, by its own id: what the function looks up before it answers for one. */
  boardOfCard: Map<string, string>
  boardOfComment: Map<string, string>
  boardOfCheck: Map<string, string>
  /** The board each file link is on, by `card id/file id`. */
  boardOfLink: Map<string, string>
  /** The files linked to cards that this person is given by the Documents page's rule. */
  files: Set<string>
}

/** Asks the database how `personId` stands to these boards. */
export async function askBoards(personId: string, boardIds: readonly string[]): Promise<BoardAnswers> {
  const p = lit(personId)
  const boards = idList(boardIds)
  const cardsOf = `(select c.id from public.board_cards c where c.board_id = any(${boards}))`
  const [row] = await sql(`
    with own as (select coalesce((select read_level = 1 from public.caller_permission_levels(${p}, 'Documents')), false) as own_only)
    select json_build_object(
      'active', coalesce((select pr.status = 'active' from public.profiles pr where pr.id = ${p}), false),
      'globalAdmin', exists (select 1 from public.global_admin_ids() g where g = ${p}),
      'teams', (select coalesce(json_agg(json_build_object('teamId', m.team_id, 'role', m.role)), '[]'::json)
                  from public.team_members m where m.user_id = ${p}),
      'groups', (select coalesce(json_agg(g.group_id), '[]'::json) from public.approver_group_members g where g.profile_id = ${p}),
      'boards', (select coalesce(json_agg(json_build_object(
                   'id', b.id, 'teamId', b.team_id, 'clientId', b.client_id, 'engagementId', b.engagement_id,
                   'entries', (select coalesce(json_agg(json_build_object(
                                 'kind', a.principal_kind, 'id', a.principal_id, 'canEdit', a.can_edit, 'canComment', a.can_edit or a.can_comment)), '[]'::json)
                                 from public.board_access a where a.board_id = b.id))), '[]'::json)
                   from public.boards b where b.id = any(${boards})),
      'clients', (select coalesce(json_agg(x.id), '[]'::json) from public.clients_for(${p}) x
                   where x.id in (select b.client_id from public.boards b where b.id = any(${boards}))),
      'engagements', (select coalesce(json_agg(x.id), '[]'::json) from public.engagements_for(${p}) x
                       where x.id in (select b.engagement_id from public.boards b where b.id = any(${boards}))),
      'cards', (select coalesce(json_agg(json_build_object('id', c.id, 'boardId', c.board_id)), '[]'::json)
                  from public.board_cards c where c.board_id = any(${boards})),
      'comments', (select coalesce(json_agg(json_build_object('id', m.id, 'boardId', c.board_id)), '[]'::json)
                     from public.board_card_comments m join public.board_cards c on c.id = m.card_id where c.board_id = any(${boards})),
      'checks', (select coalesce(json_agg(json_build_object('id', k.id, 'boardId', c.board_id)), '[]'::json)
                   from public.board_card_checks k join public.board_cards c on c.id = k.card_id where c.board_id = any(${boards})),
      'links', (select coalesce(json_agg(json_build_object('id', l.card_id || '/' || l.file_id, 'boardId', c.board_id)), '[]'::json)
                  from public.board_card_files l join public.board_cards c on c.id = l.card_id where c.board_id = any(${boards})),
      'files', (select coalesce(json_agg(distinct r.family_id), '[]'::json)
                  from public.register_for(${p}, (select own_only from own)) r
                 where r.family_id in (select l.file_id from public.board_card_files l where l.card_id in ${cardsOf}))
    ) as answers
  `)
  const answers = row.answers as Json
  const rows = (key: string) => answers[key] as Json[]
  const ids = (key: string) => (answers[key] as unknown[]).map(String)
  const teams = rows('teams')
  const caller = {
    callerId: personId,
    globalAdmin: answers.globalAdmin === true,
    teamIds: teams.map((t) => String(t.teamId)),
    adminTeamIds: teams.filter((t) => t.role === 'team_admin').map((t) => String(t.teamId)),
    groupIds: ids('groups'),
  }
  const clients = new Set(ids('clients'))
  const engagements = new Set(ids('engagements'))
  const levels = new Map<string, BoardLevel>()
  for (const board of rows('boards')) {
    const home = { clientId: board.clientId ? String(board.clientId) : null, engagementId: board.engagementId ? String(board.engagementId) : null }
    const entries = (board.entries as Json[]).map((e) => ({ kind: e.kind, id: String(e.id), canEdit: e.canEdit === true, canComment: e.canComment === true }) as AccessEntry)
    // Someone who is not active never gets as far as a board: the function turns them away first.
    const level = answers.active === true && homeSeen(home, clients, engagements) ? boardLevel(caller, String(board.teamId), entries) : 'none'
    levels.set(String(board.id), level)
  }
  const boardOf = (key: string) => new Map(rows(key).map((r) => [String(r.id), String(r.boardId)]))
  return {
    levels,
    boardOfCard: boardOf('cards'),
    boardOfComment: boardOf('comments'),
    boardOfCheck: boardOf('checks'),
    boardOfLink: boardOf('links'),
    files: new Set(ids('files')),
  }
}

/** The people among these who see a board's client or engagement, as board_home_seers answers: what settles who a card can be given to. */
export async function homeSeers(clientId: string | null, engagementId: string | null, personIds: readonly string[]): Promise<Set<string>> {
  const rows = await sql(`select s as id from public.board_home_seers(${clientId ? lit(clientId) : 'null'}, ${engagementId ? lit(engagementId) : 'null'}, ${idList(personIds)}) s`)
  return new Set(rows.map((r) => String(r.id)))
}
