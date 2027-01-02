import { internalError, jsonResponse } from "../_shared/http.ts";
import { isUuid } from "../_shared/validation.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { ARCHIVED_CARD, columnFullText, MANAGERS_DELETE_CARDS, MAX_BOARD_CARDS, MAX_CHECK_ITEMS, MAX_COMMENTS, STALE_CARD } from "../_shared/boards.ts";
import { addRefusal, copiedAnswers, leaveRefusal, parseCardAnswers, shownAnswers, takenText, uniqueAnswers } from "../_shared/board-fields.ts";
import {
  copyTitle, joiningAssignees, parseCard, parseCheckDetails, parseChecklist, parseCheckOrder, parseCheckText, parseIndex, parseNewFileIds, parseRevision,
} from "../_shared/board-cards.ts";
import { writeAudit } from "../_shared/audit.ts";
import { audited } from "../_shared/audit-guard.ts";
import { cardCreatedText, checkAddedText, checkChangeText, editedParts, listChange, listChangeText, roleChanges, roleChangeText } from "../_shared/board-audit.ts";
import { boardPeople, cardEntry, codeOf, columnNames, loadBoard, loadCard, stagesOf, strings, touchCard, type Board, type BoardContext, type Row, type Stage } from "./context.ts";
import { statusAfterMove, statusMovedText } from "../_shared/card-status.ts";
import { filesToLink } from "./files.ts";

// Cards: adding, changing, moving, copying, archiving and deleting one, and its checklist. Reading them is in
// card-reads.ts, their comments in comments.ts.

// ---------------------------------------------------------------- what a save is checked against

/**
 * A card's answers to its board's fields as sent, checked as a form's are for a card in `columnId`: the
 * answers to keep and the ones among them that must be unique, or the response that refuses them. Whether
 * another card already holds one of those is for the database to say as it saves.
 */
function checkAnswers(ctx: BoardContext, board: Board, columnId: string, sent: unknown, stored: unknown): { values: Record<string, string>; unique: Record<string, string> } | Response {
  const parsed = parseCardAnswers(board.fields, board.fieldRules, columnId, sent, stored);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, ctx.request, 400);
  return { values: parsed.values, unique: uniqueAnswers(board.fields, board.fieldRules, columnId, parsed.values) };
}

/**
 * The response that refuses these people, or null: each must be able to see the board, as the people on a
 * card must. Only the ones named are looked up, never everyone the board reaches.
 */
export async function unseenRefusal(ctx: BoardContext, board: Board, ids: readonly string[]): Promise<Response | null> {
  const asked = [...new Set(ids)];
  if (asked.length === 0) return null;
  try {
    const seeing = await boardPeople(ctx.serviceClient, board, asked);
    if (asked.every((id) => seeing.has(id))) return null;
    return jsonResponse({ error: "Everyone on a card must be able to see its board. Add them to the board first." }, ctx.request, 400);
  } catch (error) {
    return internalError(ctx.request, error, "board people");
  }
}

/** One person's name, for a line's detail. */
async function nameOfPerson(ctx: BoardContext, personId: string): Promise<string> {
  return (await buildDisplayNameMap(ctx.serviceClient, [personId])).get(personId) ?? "Unknown";
}

/** The board's labels, by id. Throws on a read error. */
async function labelIdsOf(ctx: BoardContext, boardId: string): Promise<string[]> {
  const { data, error } = await ctx.serviceClient.from("board_labels").select("id").eq("board_id", boardId);
  if (error) throw error;
  return ((data ?? []) as Row[]).map((l) => String(l.id));
}

/**
 * What the database refused a save for, as the app is told it, or null when it was something else. The
 * database checks these with the board held, so two saves at once can't both pass. `about` is the board,
 * the column the card was going to and the answers being saved, for the messages that name them.
 */
export async function cardRefusal(
  ctx: BoardContext,
  error: { message?: string } | null,
  about: { board?: Board; columnId?: string; values?: Record<string, string> } = {},
): Promise<Response | null> {
  const told = String(error?.message ?? "");
  const refuse = (message: string, status: number) => jsonResponse({ error: message }, ctx.request, status);
  if (told.includes("column_not_found")) return refuse("That stage is not one of this board's.", 400);
  if (told.includes("card_not_found")) return refuse("Card not found.", 404);
  if (told.includes("board_not_found")) return refuse("Board not found.", 404);
  if (told.includes("card_archived")) return refuse(ARCHIVED_CARD, 409);
  if (told.includes("board_full")) return refuse(`A board can hold at most ${MAX_BOARD_CARDS.toLocaleString("en-GB")} cards. Delete some first.`, 409);
  if (told.includes("card_stale")) return refuse(STALE_CARD, 409);
  if (told.includes("too_many_checks")) return refuse(`A card can have at most ${MAX_CHECK_ITEMS} checklist items.`, 409);
  if (told.includes("too_many_comments")) return refuse(`A card can have at most ${MAX_COMMENTS} comments.`, 409);
  if (told.includes("parent_gone")) return refuse("That comment is not on this card.", 400);
  if (told.includes("column_full")) {
    const { data } = about.columnId
      ? await ctx.serviceClient.from("board_columns").select("name, card_limit").eq("id", about.columnId).maybeSingle()
      : { data: null };
    return refuse(columnFullText(String(data?.name ?? "That stage"), Number(data?.card_limit ?? 0)), 409);
  }
  const taken = /answer_taken:(\S+)/.exec(told);
  if (taken && about.board) return refuse(takenText(about.board.fields, taken[1], about.values ?? {}), 409);
  return null;
}

// ---------------------------------------------------------------- cards

/**
 * POST { boardId, columnId, title, description?, dueDate?, assignees?, assigneeIds?, labelIds?, status?, priority?, custom?, index?,
 * checklist?, fileIds? }: a new card, at the end of its column unless index says where. assignees is
 * [{ id, role? }], a role left out being responsible; the older assigneeIds puts everyone on as responsible.
 * Every field that shows in that column and is required, everywhere or there, needs an answer, whether
 * custom is sent or not. Without a status or a priority it is not_started and medium. checklist is
 * [{ text, assigneeId?, dueDate? }] and fileIds the files to link, checked as attach_files checks them: the
 * card, its checklist and its files are saved together or not at all. A column whose limit holds and is
 * reached refuses the card. Answers with the card's id and its code.
 */
export const createCard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const board = await loadBoard(ctx, payload.boardId, "edit");
  if (board instanceof Response) return board;
  if (!isUuid(payload.columnId)) return jsonResponse({ error: "Invalid stage." }, request, 400);
  const index = parseIndex(payload.index);
  if (!index.ok) return jsonResponse({ error: index.error }, request, 400);
  const checklist = parseChecklist(payload.checklist);
  if (!checklist.ok) return jsonResponse({ error: checklist.error }, request, 400);
  const files = parseNewFileIds(payload.fileIds);
  if (!files.ok) return jsonResponse({ error: files.error }, request, 400);
  try {
    const parsed = parseCard(payload, await labelIdsOf(ctx, board.id), true);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, request, 400);
    const { card } = parsed;
    const itemPeople = checklist.items.map((item) => item.assigneeId).filter((id): id is string => id !== null);
    const unseen = await unseenRefusal(ctx, board, [...(card.assigneeIds ?? []), ...itemPeople]);
    if (unseen) return unseen;
    const columnId = payload.columnId.toLowerCase();
    const sent = payload.custom === undefined ? {} : payload.custom;
    const missing = addRefusal(board.fields, board.fieldRules, sent, columnId);
    if (missing) return jsonResponse({ error: missing }, request, 400);
    const answers = checkAnswers(ctx, board, columnId, sent, {});
    if (answers instanceof Response) return answers;
    const fileIds = await filesToLink(ctx, files.ids);
    if (fileIds instanceof Response) return fileIds;
    const { data, error } = await serviceClient.rpc("create_board_card", {
      p_board: board.id,
      p_column: columnId,
      p_index: index.index,
      p_title: card.title,
      p_description: card.description ?? "",
      p_due: card.dueDate ?? null,
      p_labels: card.labelIds ?? [],
      p_custom: answers.values,
      p_assignees: card.assigneeIds ?? [],
      p_actor: callerId,
      p_max: MAX_BOARD_CARDS,
      p_status: card.status,
      p_priority: card.priority,
      p_roles: card.roles ?? {},
      p_checklist: checklist.items,
      p_files: fileIds,
      p_unique: answers.unique,
    });
    if (error) return (await cardRefusal(ctx, error, { board, columnId, values: answers.values })) ?? internalError(request, error, "create card");
    const column = (await columnNames(ctx, [columnId])).get(columnId);
    // Who it was given to is part of the line: nothing else says who was put on a new card.
    const names = await buildDisplayNameMap(serviceClient, card.assigneeIds ?? []);
    await writeAudit(serviceClient, cardEntry(ctx, { id: data, title: card.title }, board, "card_created",
      cardCreatedText(column ?? null, checklist.items.length, fileIds.length, (card.assigneeIds ?? []).map((id) => names.get(id) ?? "Unknown"))));
    return jsonResponse({ id: data, code: await codeOf(ctx, "board_cards", data), message: "Card added." }, request);
  } catch (error) {
    return internalError(request, error, "create card");
  }
};

/**
 * POST { id, title?, description?, dueDate?, assignees?, assigneeIds?, labelIds?, status?, priority?, custom?, revision?, columnId?, index? }:
 * only what is sent changes. assignees is the people whole, [{ id, role? }]; the older assigneeIds is too,
 * but leaves the role of anyone already on the card as it is. A dueDate of null clears it. Someone already
 * on the card stays even if they no longer see the board; only the people being added must.
 *
 * revision is the one the card had when it was read: sent, and no longer the card's, the save is refused,
 * as someone else changed the card meanwhile. Not sent, the save goes through whatever has happened.
 *
 * columnId, when it is another column, moves the card there in the same save, to index (none is the end).
 * The answers as they will stand are then checked for both columns: nothing the card must have before it
 * leaves the one it is in may be missing, and the one it goes to is checked as a new card's is. The details
 * and the move are saved together or not at all. The card's own column, or none, changes nothing here. A move
 * sets the card's status as move_card's does, unless status is sent too, and the answer gives it ({ status }).
 */
export const updateCard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.id, "edit");
  if (loaded instanceof Response) return loaded;
  const { card: stored, board } = loaded;
  const cardId = String(stored.id);
  const revision = parseRevision(payload.revision);
  if (!revision.ok) return jsonResponse({ error: revision.error }, request, 400);
  const index = parseIndex(payload.index);
  if (!index.ok) return jsonResponse({ error: index.error }, request, 400);
  const from = String(stored.column_id);
  let to: string | null = null;
  if (payload.columnId !== undefined && payload.columnId !== null && payload.columnId !== "") {
    if (!isUuid(payload.columnId)) return jsonResponse({ error: "Invalid stage." }, request, 400);
    if (payload.columnId.toLowerCase() !== from) to = payload.columnId.toLowerCase();
  }
  try {
    const parsed = parseCard(payload, await labelIdsOf(ctx, board.id), false);
    if (!parsed.ok) return jsonResponse({ error: parsed.error }, request, 400);
    const { card } = parsed;
    if (Object.keys(card).length === 0 && payload.custom === undefined && !to) return jsonResponse({ error: "There is nothing to change." }, request, 400);
    let people = { added: [] as string[], removed: [] as string[] };
    let roles: Record<string, string> = {};
    if (card.assigneeIds) {
      const { data, error } = await serviceClient.from("board_card_assignees").select("profile_id, role").eq("card_id", cardId);
      if (error) throw error;
      const current = ((data ?? []) as Row[]).map((a) => String(a.profile_id));
      roles = roleChanges(Object.fromEntries(((data ?? []) as Row[]).map((a) => [String(a.profile_id), String(a.role)])), card.roles ?? {});
      const unseen = await unseenRefusal(ctx, board, joiningAssignees(card.assigneeIds, current));
      if (unseen) return unseen;
      people = listChange(current, card.assigneeIds);
    }
    // Checked for the column the card will be in once this is saved.
    const answers = payload.custom === undefined ? undefined : checkAnswers(ctx, board, to ?? from, payload.custom, stored.custom);
    if (answers instanceof Response) return answers;
    let stages = new Map<string, Stage>();
    if (to) {
      const after = answers?.values ?? stored.custom;
      stages = await stagesOf(ctx, [board.id]);
      const held = leaveRefusal(board.fields, board.fieldRules, after, from, stages.get(from)?.name ?? "Unknown");
      if (held) return jsonResponse({ error: held }, request, 400);
      const missing = addRefusal(board.fields, board.fieldRules, after, to, true);
      if (missing) return jsonResponse({ error: missing }, request, 400);
    }
    const custom = answers?.values;
    const patch: Row = {};
    if (card.title !== undefined) patch.title = card.title;
    if (card.description !== undefined) patch.description = card.description;
    if (card.dueDate !== undefined) patch.due_date = card.dueDate;
    if (card.labelIds !== undefined) patch.label_ids = card.labelIds;
    if (card.status !== undefined) patch.status = card.status;
    if (card.priority !== undefined) patch.priority = card.priority;
    if (custom !== undefined) patch.custom = custom;
    const { error } = await serviceClient.rpc("update_board_card", {
      p_card: cardId,
      p_patch: patch,
      p_assignees: card.assigneeIds ?? null,
      p_actor: callerId,
      p_roles: card.roles ?? {},
      p_revision: revision.revision,
      p_unique: answers?.unique ?? {},
      p_column: to,
      p_index: to ? index.index : null,
    });
    if (error) return (await cardRefusal(ctx, error, { board, columnId: to ?? from, values: custom })) ?? internalError(request, error, "update card");
    // Only what really changed is a line: the app sends the whole card on every save.
    const parts = editedParts(
      { title: String(stored.title), description: String(stored.description ?? ""), dueDate: typeof stored.due_date === "string" ? stored.due_date : null, labelIds: strings(stored.label_ids), custom: stored.custom, status: String(stored.status), priority: String(stored.priority) },
      { ...card, custom },
    );
    const now = { ...stored, title: card.title ?? stored.title };
    if (parts.length > 0) await writeAudit(serviceClient, cardEntry(ctx, now, board, "card_edited", `Changed: ${parts.join(", ")}`));
    // A change of someone's part alone is a line too.
    if (people.added.length + people.removed.length + Object.keys(roles).length > 0) {
      const names = await buildDisplayNameMap(serviceClient, [...people.added, ...people.removed, ...Object.keys(roles)]);
      const nameOf = (id: string) => names.get(id) ?? "Unknown";
      const said = [listChangeText(people, nameOf), roleChangeText(roles, nameOf)].filter(Boolean).join(" ");
      await writeAudit(serviceClient, cardEntry(ctx, now, board, "card_assigned", said));
    }
    // The status the move gave it is part of the move's line; one sent with it is in the edit's.
    const before = String(stored.status);
    const status = card.status ?? (to ? statusAfterMove(before, stages.get(from) ?? null, stages.get(to) ?? null) : before);
    if (to) {
      const moved = `From "${stages.get(from)?.name ?? "Unknown"}" to "${stages.get(to)?.name ?? "Unknown"}"`;
      await writeAudit(serviceClient, cardEntry(ctx, now, board, "card_moved", moved + (card.status === undefined ? statusMovedText(before, status) : "")));
    }
    return jsonResponse({ message: "Card saved.", status }, request);
  } catch (error) {
    return internalError(request, error, "update card");
  }
};

/**
 * POST { id, columnId, index? }: moves a card to a column of its board. index is where it ends up among that
 * column's other cards, from 0; none, or one past the end, is the end. A card can't leave a column for
 * another while a field that must be answered before leaving it has no answer, nor enter one while a field
 * required there has none, nor one whose limit holds and is reached. Into another column the card's status
 * follows: Completed on reaching the Done stage, In Progress on leaving it (a Completed card) or on leaving the
 * board's first stage (a Not Started one), Blocked left alone (card-status.ts). The answer gives it ({ status }).
 */
export const moveCard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.id, "edit");
  if (loaded instanceof Response) return loaded;
  if (!isUuid(payload.columnId)) return jsonResponse({ error: "Invalid stage." }, request, 400);
  const index = parseIndex(payload.index);
  if (!index.ok) return jsonResponse({ error: index.error }, request, 400);
  const { card, board } = loaded;
  const from = String(card.column_id);
  const to = payload.columnId.toLowerCase();
  const stages = from !== to ? await stagesOf(ctx, [board.id]) : new Map<string, Stage>();
  if (from !== to) {
    const name = stages.get(from)?.name ?? "Unknown";
    const held = leaveRefusal(board.fields, board.fieldRules, card.custom, from, name);
    if (held) return jsonResponse({ error: held }, request, 400);
    const missing = addRefusal(board.fields, board.fieldRules, card.custom, to, true);
    if (missing) return jsonResponse({ error: missing }, request, 400);
  }
  const { error } = await serviceClient.rpc("move_board_card", { p_card: card.id, p_column: to, p_index: index.index, p_actor: callerId });
  if (error) return (await cardRefusal(ctx, error, { columnId: to })) ?? internalError(request, error, "move card");
  // A new place in the same column is not a line.
  const before = String(card.status);
  const status = from !== to ? statusAfterMove(before, stages.get(from) ?? null, stages.get(to) ?? null) : before;
  if (from !== to) {
    await writeAudit(serviceClient, cardEntry(ctx, card, board, "card_moved",
      `From "${stages.get(from)?.name ?? "Unknown"}" to "${stages.get(to)?.name ?? "Unknown"}"${statusMovedText(before, status)}`));
  }
  return jsonResponse({ message: "Card moved.", status }, request);
};

/**
 * POST { id }: deletes a card for good, with its checklist, comments and file links. The files stay. An
 * archived card can be deleted too. Only for whoever manages the board: anyone else who may change its
 * cards archives one instead, which can be undone.
 */
export const deleteCard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, payload } = ctx;
  const loaded = await loadCard(ctx, payload.id, "view", { archivedOk: true });
  if (loaded instanceof Response) return loaded;
  if (loaded.board.level !== "manage") return jsonResponse({ error: MANAGERS_DELETE_CARDS }, request, 403);
  // A delete is in the audit log before it happens.
  const failed = await audited(serviceClient, request, cardEntry(ctx, loaded.card, loaded.board, "card_deleted"), async () => {
    const { error } = await serviceClient.rpc("delete_board_card", { p_card: loaded.card.id });
    return error ? internalError(request, error, "delete card") : null;
  });
  if (failed) return failed;
  return jsonResponse({ message: "Card deleted." }, request);
};

/**
 * POST { id, archived }: archives a card (true) or restores it (false). Archived, it leaves the board, My
 * Cards, searches and counts, and can be read and deleted but not changed. Restored, it goes to the end of
 * the column it was in, or of the board's first column when that one has since been removed. The state it
 * already has changes nothing.
 */
export const archiveCard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.id, "edit", { archivedOk: true });
  if (loaded instanceof Response) return loaded;
  if (typeof payload.archived !== "boolean") return jsonResponse({ error: "archived must be true or false." }, request, 400);
  const { card, board } = loaded;
  const message = payload.archived ? "Card archived." : "Card restored.";
  if (payload.archived === !!card.archived_at) return jsonResponse({ message }, request);
  const { error } = await serviceClient.rpc("archive_board_card", { p_card: card.id, p_archived: payload.archived, p_actor: callerId, p_max: MAX_BOARD_CARDS });
  if (error) return (await cardRefusal(ctx, error)) ?? internalError(request, error, "archive card");
  const column = (await columnNames(ctx, [String(card.column_id)])).get(String(card.column_id));
  await writeAudit(serviceClient, cardEntry(ctx, card, board, payload.archived ? "card_archived" : "card_restored", column ? `${payload.archived ? "From" : "To"} "${column}"` : null));
  return jsonResponse({ message }, request);
};

/** Who is on a card, and who its checklist items are for. Throws on a read error. */
async function peopleOn(ctx: BoardContext, cardId: string): Promise<{ assignees: string[]; itemPeople: string[]; items: number }> {
  const [onCard, checks] = await Promise.all([
    ctx.serviceClient.from("board_card_assignees").select("profile_id").eq("card_id", cardId),
    ctx.serviceClient.from("board_card_checks").select("assignee").eq("card_id", cardId),
  ]);
  if (onCard.error ?? checks.error) throw onCard.error ?? checks.error;
  const items = (checks.data ?? []) as Row[];
  return {
    assignees: ((onCard.data ?? []) as Row[]).map((a) => String(a.profile_id)),
    itemPeople: items.map((k) => k.assignee).filter((id): id is string => typeof id === "string"),
    items: items.length,
  };
}

/**
 * POST { id, checklist? }: a copy of a card, straight after it in its column, called "Copy of <title>". It
 * has the original's description, due date, labels, priority and answers, and the people on it who still
 * see the board; its status starts over, and it has no comments and no files. With checklist true it has
 * the original's checklist, unticked. An answer that must be unique on the board is not copied, as two
 * cards can't hold it. It is a new card: the column's limit, the board's cap and the fields a card needs to
 * be added there all apply. It has a code of its own, sent back with its id.
 */
export const copyCard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.id, "edit");
  if (loaded instanceof Response) return loaded;
  if (payload.checklist !== undefined && typeof payload.checklist !== "boolean") return jsonResponse({ error: "checklist must be true or false." }, request, 400);
  const withChecklist = payload.checklist === true;
  const { card, board } = loaded;
  const cardId = String(card.id);
  const columnId = String(card.column_id);
  const custom = copiedAnswers(board.fields, card.custom);
  const missing = addRefusal(board.fields, board.fieldRules, custom, columnId);
  if (missing) return jsonResponse({ error: missing }, request, 400);
  try {
    const on = await peopleOn(ctx, cardId);
    const seeing = await boardPeople(serviceClient, board, [...new Set([...on.assignees, ...(withChecklist ? on.itemPeople : [])])]);
    const title = copyTitle(String(card.title));
    const { data, error } = await serviceClient.rpc("copy_board_card", {
      p_card: cardId, p_title: title, p_custom: custom, p_people: [...seeing.keys()], p_checklist: withChecklist, p_actor: callerId, p_max: MAX_BOARD_CARDS,
    });
    if (error) return (await cardRefusal(ctx, error, { columnId })) ?? internalError(request, error, "copy card");
    const column = (await columnNames(ctx, [columnId])).get(columnId);
    const names = on.assignees.filter((id) => seeing.has(id)).map((id) => seeing.get(id) ?? "Unknown");
    await writeAudit(serviceClient, cardEntry(ctx, { id: data, title }, board, "card_created",
      cardCreatedText(column ?? null, withChecklist ? on.items : 0, 0, names, Number(card.number), String(card.code))));
    return jsonResponse({ id: data, code: await codeOf(ctx, "board_cards", data), message: "Card copied." }, request);
  } catch (error) {
    return internalError(request, error, "copy card");
  }
};

/**
 * POST { id, boardId, columnId? }: moves a card to another board of the same team, to the end of columnId
 * or of that board's first column. The caller must be able to change the cards of both boards. The card
 * keeps its title, description, due date, status, priority, checklist, comments and files. Its labels are
 * the old board's and are dropped; an answer is kept where the new board has a field under the same key;
 * and someone who can't see the new board comes off the card and off its checklist items. It takes the new
 * board's next number and keeps its code. The new column's limit, the new board's cap and the fields a card needs to enter
 * that column all apply, and it is all saved together or not at all. Its status follows the move as move_card's
 * does, from the stage it left to the one it lands in, and the answer gives it ({ status }).
 */
export const moveCardToBoard = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.id, "edit");
  if (loaded instanceof Response) return loaded;
  const target = await loadBoard(ctx, payload.boardId, "edit");
  if (target instanceof Response) return target;
  const { card, board } = loaded;
  if (target.id === board.id) return jsonResponse({ error: "This card is already on that board." }, request, 400);
  if (target.teamId !== board.teamId) return jsonResponse({ error: "A card can only be moved to a board of the same team." }, request, 400);
  const named = payload.columnId !== undefined && payload.columnId !== null && payload.columnId !== "";
  if (named && !isUuid(payload.columnId)) return jsonResponse({ error: "Invalid stage." }, request, 400);
  try {
    let columnId = named ? String(payload.columnId).toLowerCase() : "";
    if (!named) {
      const { data, error } = await serviceClient.from("board_columns").select("id").eq("board_id", target.id).order("pos").order("id").limit(1);
      if (error) throw error;
      if (!data || data.length === 0) return jsonResponse({ error: "That board has no stages." }, request, 400);
      columnId = String(data[0].id);
    }
    const custom = shownAnswers(target.fields, card.custom);
    const missing = addRefusal(target.fields, target.fieldRules, custom, columnId, true);
    if (missing) return jsonResponse({ error: missing }, request, 400);
    const on = await peopleOn(ctx, String(card.id));
    const seeing = await boardPeople(serviceClient, target, [...new Set([...on.assignees, ...on.itemPeople])]);
    const { error } = await serviceClient.rpc("move_card_to_board", {
      p_card: card.id, p_board: target.id, p_column: columnId, p_custom: custom, p_people: [...seeing.keys()], p_actor: callerId, p_max: MAX_BOARD_CARDS,
      p_unique: uniqueAnswers(target.fields, target.fieldRules, columnId, custom),
    });
    if (error) return (await cardRefusal(ctx, error, { board: target, columnId, values: custom })) ?? internalError(request, error, "move card to board");
    const stages = await stagesOf(ctx, [board.id, target.id]);
    const before = String(card.status);
    const status = statusAfterMove(before, stages.get(String(card.column_id)) ?? null, stages.get(columnId) ?? null);
    // The line is the new board's, where the card now is; the card's own history has it either way.
    await writeAudit(serviceClient, cardEntry(ctx, card, target, "card_moved_board", `From "${board.name}" to "${target.name}"${statusMovedText(before, status)}`));
    return jsonResponse({ message: `Card moved to "${target.name}".`, status }, request);
  } catch (error) {
    return internalError(request, error, "move card to board");
  }
};

// ---------------------------------------------------------------- checklist

/** A checklist item and its card, for a caller who may change the card, or the response that refuses them. */
async function loadCheckItem(ctx: BoardContext, id: unknown): Promise<{ item: Row; cardId: string; card: Row; board: Board } | Response> {
  const { request, serviceClient } = ctx;
  if (!isUuid(id)) return jsonResponse({ error: "Invalid checklist item." }, request, 400);
  const { data, error } = await serviceClient.from("board_card_checks").select("id, card_id, text, done, assignee, due_date").eq("id", id).maybeSingle();
  if (error) return internalError(request, error, "read checklist item");
  const missing = () => jsonResponse({ error: "Checklist item not found." }, request, 404);
  if (!data) return missing();
  const loaded = await loadCard(ctx, data.card_id, "edit");
  if (loaded instanceof Response) return loaded.status === 404 ? missing() : loaded;
  return { item: data as Row, cardId: String(data.card_id), ...loaded };
}

/**
 * POST { cardId, text, assigneeId?, dueDate? }: a new checklist item, at the end, for someone and due on a
 * day if it says. The database counts the card's items as it saves.
 */
export const addCheckItem = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.cardId, "edit");
  if (loaded instanceof Response) return loaded;
  const text = parseCheckText(payload.text);
  if (!text.ok) return jsonResponse({ error: text.error }, request, 400);
  const details = parseCheckDetails(payload);
  if (!details.ok) return jsonResponse({ error: details.error }, request, 400);
  const unseen = await unseenRefusal(ctx, loaded.board, details.assigneeId ? [details.assigneeId] : []);
  if (unseen) return unseen;
  const { data, error } = await serviceClient.rpc("add_board_check", {
    p_card: loaded.card.id, p_text: text.text, p_assignee: details.assigneeId ?? null, p_due: details.dueDate ?? null, p_actor: callerId, p_max: MAX_CHECK_ITEMS,
  });
  if (error) return (await cardRefusal(ctx, error)) ?? internalError(request, error, "add checklist item");
  const forWhom = details.assigneeId ? await nameOfPerson(ctx, details.assigneeId) : null;
  await writeAudit(serviceClient, cardEntry(ctx, loaded.card, loaded.board, "card_checklist_changed", checkAddedText(text.text, forWhom, details.dueDate ?? null)));
  return jsonResponse({ id: data, message: "Item added." }, request);
};

/** POST { id, text?, done?, assigneeId?, dueDate? }: only what is sent changes. An assigneeId or dueDate of null clears it. */
export const updateCheckItem = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCheckItem(ctx, payload.id);
  if (loaded instanceof Response) return loaded;
  const change: Row = {};
  if (payload.text !== undefined) {
    const text = parseCheckText(payload.text);
    if (!text.ok) return jsonResponse({ error: text.error }, request, 400);
    change.text = text.text;
  }
  if (payload.done !== undefined) {
    if (typeof payload.done !== "boolean") return jsonResponse({ error: "done must be true or false." }, request, 400);
    change.done = payload.done;
  }
  const details = parseCheckDetails(payload);
  if (!details.ok) return jsonResponse({ error: details.error }, request, 400);
  const before = {
    text: String(loaded.item.text), done: loaded.item.done === true,
    assigneeId: typeof loaded.item.assignee === "string" ? loaded.item.assignee : null,
    dueDate: typeof loaded.item.due_date === "string" ? loaded.item.due_date : null,
  };
  if (details.assigneeId !== undefined) {
    // Whoever it is already for stays, as someone on a card does: only a new person must see the board.
    const unseen = details.assigneeId && details.assigneeId !== before.assigneeId ? await unseenRefusal(ctx, loaded.board, [details.assigneeId]) : null;
    if (unseen) return unseen;
    change.assignee = details.assigneeId;
    // Who gave it to them, for the news read. The database notes when.
    if (details.assigneeId !== before.assigneeId) change.assigned_by = details.assigneeId ? callerId : null;
  }
  if (details.dueDate !== undefined) change.due_date = details.dueDate;
  if (Object.keys(change).length === 0) return jsonResponse({ error: "There is nothing to change." }, request, 400);
  const { error } = await serviceClient.from("board_card_checks").update(change).eq("id", loaded.item.id);
  if (error) return internalError(request, error, "update checklist item");
  await touchCard(ctx, loaded.cardId);
  const forWhom = details.assigneeId && details.assigneeId !== before.assigneeId ? await nameOfPerson(ctx, details.assigneeId) : undefined;
  const changed = checkChangeText(before, { text: change.text as string | undefined, done: change.done as boolean | undefined, assigneeId: details.assigneeId, dueDate: details.dueDate }, forWhom);
  if (changed) await writeAudit(serviceClient, cardEntry(ctx, loaded.card, loaded.board, "card_checklist_changed", changed));
  return jsonResponse({ message: "Item saved." }, request);
};

/** POST { id }: takes an item off the checklist. */
export const removeCheckItem = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, payload } = ctx;
  const loaded = await loadCheckItem(ctx, payload.id);
  if (loaded instanceof Response) return loaded;
  // A delete is in the audit log before it happens.
  const failed = await audited(serviceClient, request, cardEntry(ctx, loaded.card, loaded.board, "card_checklist_changed", `Removed "${loaded.item.text}"`), async () => {
    const { error } = await serviceClient.from("board_card_checks").delete().eq("id", loaded.item.id);
    return error ? internalError(request, error, "remove checklist item") : null;
  });
  if (failed) return failed;
  await touchCard(ctx, loaded.cardId);
  return jsonResponse({ message: "Item removed." }, request);
};

/** POST { cardId, ids }: the checklist in a new order: every item's id, first to last. */
export const orderCheckItems = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, payload } = ctx;
  const loaded = await loadCard(ctx, payload.cardId, "edit");
  if (loaded instanceof Response) return loaded;
  const cardId = String(loaded.card.id);
  const { data, error: readError } = await serviceClient.from("board_card_checks").select("id").eq("card_id", cardId);
  if (readError) return internalError(request, readError, "read checklist");
  const order = parseCheckOrder(payload.ids, ((data ?? []) as Row[]).map((k) => String(k.id)));
  if (!order.ok) return jsonResponse({ error: order.error }, request, 400);
  const { error } = await serviceClient.rpc("order_board_checks", { p_card: cardId, p_ids: order.ids });
  if (error) return internalError(request, error, "order checklist");
  await touchCard(ctx, cardId);
  await writeAudit(serviceClient, cardEntry(ctx, loaded.card, loaded.board, "card_checklist_changed", "Reordered"));
  return jsonResponse({ message: "Checklist saved." }, request);
};
