import type { ServiceClient } from "../_shared/service-client.ts";
import { internalError, jsonResponse } from "../_shared/http.ts";
import { isUuid } from "../_shared/validation.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { selectForIds } from "../_shared/paging.ts";
import { MAX_ARCHIVED_CARDS, MAX_BOARD_CARDS, MAX_FOUND_CARDS, MAX_MY_CARDS, reaches } from "../_shared/boards.ts";
import { shownAnswers } from "../_shared/board-fields.ts";
import { DEFAULT_CARD_PRIORITY, DEFAULT_CARD_ROLE, DEFAULT_CARD_STATUS, orderAssignees, parseCardSearch } from "../_shared/board-cards.ts";
import { writeAudit } from "../_shared/audit.ts";
import { BOARD_COLUMNS, boardPeople, cardEntry, loadBoard, loadCard, strings, withLevels, type Board, type BoardContext, type Row } from "./context.ts";
import { commentPeople, mentionedHere, readThreads, shownComments } from "./comments.ts";
import { cardFiles } from "./files.ts";

// Cards: reading them. A board's faces, a card whole, My Cards, search, a board's archived cards and the
// people a card can be given to.

/**
 * Cards as a board shows them, straight from board_card_faces, with the people on them: each by name, with
 * their part in the card, when they were added and their own country. The cards on the board unless
 * `archived` says the archived ones (true) or either (null). The rows come in the order asked for. Throws
 * on a read error.
 */
export async function readFaces(
  ctx: BoardContext,
  boards: readonly Board[],
  only: { cardId?: string; assignee?: string; limit?: number; archived?: boolean | null; search?: { pattern: string; number: number | null; code: string | null } } = {},
) {
  if (boards.length === 0) return [];
  const { data, error } = await ctx.serviceClient.rpc("board_card_faces", {
    p_boards: boards.map((b) => b.id),
    p_card: only.cardId ?? null,
    p_assignee: only.assignee ?? null,
    p_limit: only.limit ?? MAX_BOARD_CARDS + 1,
    p_reader: ctx.callerId,
    p_archived: only.archived === undefined ? false : only.archived,
    p_search: only.search?.pattern ?? null,
    p_number: only.search?.number ?? null,
    p_code: only.search?.code ?? null,
  });
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  const peopleOf = (r: Row) => (Array.isArray(r.people) ? r.people as Row[] : []);
  const archivers = rows.map((r) => r.archived_by).filter((id): id is string => typeof id === "string");
  const names = await buildDisplayNameMap(ctx.serviceClient, [...rows.flatMap((r) => peopleOf(r).map((p) => String(p.id))), ...archivers]);
  const fieldsOf = new Map(boards.map((b) => [b.id, b.fields]));
  return rows.map((r) => ({
    id: String(r.id),
    boardId: String(r.board_id),
    columnId: String(r.column_id),
    // Its number on its board, from 1 in the order the cards were made.
    number: Number(r.number),
    // Its ID: C- and eight characters, its own for good, whatever board it moves to.
    code: String(r.code),
    // Raised by every save of its details and every move to another column; a save can be made against it.
    revision: Number(r.revision ?? 0),
    // Where it sits in its column: only the order means anything, the numbers have gaps.
    position: Number(r.pos),
    // When it entered the column it is in, for the app to set against the column's times.
    enteredAt: r.entered_at,
    title: String(r.title),
    dueDate: r.due_date ?? null,
    status: String(r.status ?? DEFAULT_CARD_STATUS),
    priority: String(r.priority ?? DEFAULT_CARD_PRIORITY),
    assignees: orderAssignees(peopleOf(r).map((p) => ({
      id: String(p.id),
      displayName: names.get(String(p.id)) ?? "Unknown",
      role: String(p.role ?? DEFAULT_CARD_ROLE),
      addedAt: String(p.addedAt),
      countryCode: typeof p.countryCode === "string" ? p.countryCode : null,
    }))),
    labelIds: strings(r.label_ids),
    checklistDone: Number(r.checklist_done ?? 0),
    checklistTotal: Number(r.checklist_total ?? 0),
    commentCount: Number(r.comment_count ?? 0),
    // A comment by someone else that the caller has not read.
    unreadComments: r.unread === true,
    fileCount: Number(r.file_count ?? 0),
    custom: shownAnswers(fieldsOf.get(String(r.board_id)) ?? [], r.custom),
    archivedAtUtc: r.archived_at ?? null,
    // No name on a card the hourly job archived.
    archivedByDisplayName: typeof r.archived_by === "string" ? (names.get(r.archived_by) ?? "Unknown") : null,
  }));
}

type Face = Awaited<ReturnType<typeof readFaces>>[number];

/** Faces from several boards, each with its board's and its column's name and the column's times. Throws on a read error. */
async function placed(ctx: BoardContext, faces: readonly Face[], boards: readonly Board[]) {
  const columnIds = [...new Set(faces.map((f) => f.columnId))];
  const columns = columnIds.length
    ? await ctx.serviceClient.from("board_columns").select("id, name, min_hours, max_hours").in("id", columnIds)
    : { data: [], error: null };
  if (columns.error) throw columns.error;
  const columnOf = new Map(((columns.data ?? []) as Row[]).map((c) => [String(c.id), c]));
  const boardName = new Map(boards.map((b) => [b.id, b.name]));
  return faces.map((f) => ({
    ...f,
    boardName: boardName.get(f.boardId) ?? "",
    columnName: String(columnOf.get(f.columnId)?.name ?? ""),
    minHours: columnOf.get(f.columnId)?.min_hours ?? null,
    maxHours: columnOf.get(f.columnId)?.max_hours ?? null,
  }));
}

/** The boards of a team the caller can see that are not archived. Throws on a read error. */
async function openBoards(ctx: BoardContext, teamId: string): Promise<Board[]> {
  const { data, error } = await ctx.serviceClient.from("boards").select(BOARD_COLUMNS).eq("team_id", teamId).is("archived_at", null).order("name");
  if (error) throw error;
  return (await withLevels(ctx, (data ?? []) as Row[])).filter((b) => b.level !== "none");
}

// ---------------------------------------------------------------- reads

/**
 * GET ?action=card&id=: one card, whole: its face, description, checklist (each item with who it is for and
 * the day it is due), its latest 30 threads of comments (a first comment with all its replies, oldest
 * first, and moreComments when there are older ones for card_comments to give), the files on it the caller
 * may see (and how many they may not), and who made and last changed it. An archived card reads the same.
 */
export async function readCard(ctx: BoardContext, params: URLSearchParams): Promise<Response> {
  const { request, serviceClient, callerId } = ctx;
  const loaded = await loadCard(ctx, params.get("id"), "view");
  if (loaded instanceof Response) return loaded;
  const { card, board } = loaded;
  const cardId = String(card.id);
  try {
    const [faces, checks, threads, files] = await Promise.all([
      readFaces(ctx, [board], { cardId, archived: null }),
      serviceClient.from("board_card_checks").select("id, text, done, assignee, due_date").eq("card_id", cardId).order("pos").order("id"),
      readThreads(ctx, cardId, null),
      cardFiles(ctx, cardId),
    ]);
    if (checks.error) throw checks.error;
    if (faces.length === 0) return jsonResponse({ error: "Card not found." }, request, 404);
    const items = (checks.data ?? []) as Row[];
    const stillHere = await mentionedHere(ctx, threads.rows);
    const people = [card.created_by, card.updated_by, ...items.map((k) => k.assignee)].filter((id): id is string => typeof id === "string");
    const [names] = await Promise.all([
      buildDisplayNameMap(serviceClient, [...people, ...commentPeople(threads.rows, stillHere)]),
      // Once a while, not on every read: the app reads the card again after each change to it.
      writeAudit(serviceClient, cardEntry(ctx, card, board, "card_viewed")),
    ]);
    const nameOf = (id: unknown) => (typeof id === "string" ? (names.get(id) ?? "Unknown") : null);
    return jsonResponse({
      card: {
        ...faces[0],
        // The caller, as the people on a card are named, so the app can offer Assign to Me.
        me: callerId,
        description: String(card.description ?? ""),
        checklist: items.map((k) => ({
          id: k.id, text: k.text, done: k.done === true,
          assigneeId: k.assignee ?? null, assigneeName: nameOf(k.assignee), dueDate: k.due_date ?? null,
        })),
        comments: shownComments(threads.rows, names, stillHere, callerId),
        moreComments: threads.more,
        files: files.files,
        hiddenFiles: files.hidden,
        createdAtUtc: card.created_at,
        createdByDisplayName: nameOf(card.created_by),
        modifiedAtUtc: card.updated_at ?? null,
        modifiedByDisplayName: nameOf(card.updated_by),
        canComment: reaches(board.level, "comment"),
        canEdit: reaches(board.level, "edit"),
        canManage: board.level === "manage",
      },
    }, request);
  } catch (error) {
    return internalError(request, error, "read card");
  }
}

/**
 * GET ?action=my_cards&teamId=: every card the caller is on, across the boards of a team they can see, that
 * is not in a Done column. Soonest due first, the ones with no due date last. Archived cards and the cards
 * of archived boards are left out.
 */
export async function readMyCards(ctx: BoardContext, params: URLSearchParams): Promise<Response> {
  const { request, callerId } = ctx;
  const teamId = params.get("teamId");
  if (!isUuid(teamId)) return jsonResponse({ error: "A valid team id is required." }, request, 400);
  try {
    const boards = await openBoards(ctx, teamId);
    const faces = await readFaces(ctx, boards, { assignee: callerId, limit: MAX_MY_CARDS + 1 });
    // Soonest due first; a day sorts as text, and no day comes last.
    faces.sort((a, b) => String(a.dueDate ?? "9999").localeCompare(String(b.dueDate ?? "9999")) || a.title.localeCompare(b.title));
    return jsonResponse({ cards: await placed(ctx, faces.slice(0, MAX_MY_CARDS), boards), truncated: faces.length > MAX_MY_CARDS }, request);
  } catch (error) {
    return internalError(request, error, "my cards");
  }
}

/**
 * GET ?action=search_cards&teamId=&q=: the cards on the boards of a team the caller can see whose title or
 * description holds what was typed, or whose number is it ("142" or "#142"), or whose ID holds it
 * ("C-7KQ4M9XA", "c-7kq" or "kq4m"). At most 50, shaped as My Cards' are. Archived cards and the cards of archived boards are left out.
 */
export async function readSearchCards(ctx: BoardContext, params: URLSearchParams): Promise<Response> {
  const { request } = ctx;
  const teamId = params.get("teamId");
  if (!isUuid(teamId)) return jsonResponse({ error: "A valid team id is required." }, request, 400);
  const search = parseCardSearch(params.get("q"));
  if (!search.ok) return jsonResponse({ error: search.error }, request, 400);
  try {
    const boards = await openBoards(ctx, teamId);
    const faces = await readFaces(ctx, boards, { search, limit: MAX_FOUND_CARDS + 1 });
    return jsonResponse({ cards: await placed(ctx, faces.slice(0, MAX_FOUND_CARDS), boards), truncated: faces.length > MAX_FOUND_CARDS }, request);
  } catch (error) {
    return internalError(request, error, "search cards");
  }
}

/** GET ?action=archived_cards&id=<board>: the board's archived cards as faces, the newest archived first, at most 500. */
export async function readArchivedCards(ctx: BoardContext, params: URLSearchParams): Promise<Response> {
  const { request } = ctx;
  const board = await loadBoard(ctx, params.get("id"), "view");
  if (board instanceof Response) return board;
  try {
    const faces = await readFaces(ctx, [board], { archived: true, limit: MAX_ARCHIVED_CARDS + 1 });
    return jsonResponse({ cards: faces.slice(0, MAX_ARCHIVED_CARDS), truncated: faces.length > MAX_ARCHIVED_CARDS }, request);
  } catch (error) {
    return internalError(request, error, "archived cards");
  }
}

/** When each of these people last signed in, by id. It is kept on the login, not the profile. Throws on a read error. */
async function lastSignIns(serviceClient: ServiceClient, ids: readonly string[]): Promise<Map<string, string>> {
  const { data, error } = await selectForIds([...ids], (chunk) => serviceClient.rpc("sign_ins_of", { p_users: chunk }).order("user_id"));
  if (error) throw error;
  return new Map(data.filter((u) => typeof u.last_sign_in_at === "string").map((u) => [String(u.user_id), String(u.last_sign_in_at)]));
}

/**
 * GET ?action=board_people&id=: who a card of the board can be given to or can be mentioned, which is
 * everyone who can see it, each with their own country and when they last signed in. For whoever may at
 * least comment: someone who only reads the board has nobody to name.
 */
export async function readBoardPeople(ctx: BoardContext, params: URLSearchParams): Promise<Response> {
  const { request, serviceClient } = ctx;
  const board = await loadBoard(ctx, params.get("id"), "comment");
  if (board instanceof Response) return board;
  try {
    const seen = await boardPeople(serviceClient, board);
    const [countries, signedIn] = await Promise.all([
      selectForIds([...seen.keys()], (chunk) => serviceClient.from("profiles").select("id, country_code").in("id", chunk).order("id")),
      lastSignIns(serviceClient, [...seen.keys()]),
    ]);
    if (countries.error) throw countries.error;
    const countryOf = new Map(countries.data.map((p) => [String(p.id), String(p.country_code ?? "").trim().toUpperCase() || null]));
    const people = [...seen].map(([id, displayName]) => ({
      id, displayName, countryCode: countryOf.get(id) ?? null, lastSignInAt: signedIn.get(id) ?? null,
    }));
    return jsonResponse({ people: people.sort((a, b) => a.displayName.localeCompare(b.displayName)) }, request);
  } catch (error) {
    return internalError(request, error, "board people");
  }
}
