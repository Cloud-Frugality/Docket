// The boards.* tools: boards, cards, checklists and setting boards up, through board_administration's handlers.

import { takeHeavyReadToken } from "../_shared/rate-limit.ts";
import { logAdminEvent, type AdminEventInput } from "../_shared/admin-events.ts";
import { placeFor } from "../_shared/document-access-load.ts";
import { BOARDS_OFF } from "../_shared/boards.ts";
import type { ToolArgs } from "../_shared/mcp-tool-args.ts";
import {
  boardPeopleListed, cardLink, cardsMatching, matchPeople, pickAllByName, pickByName, stagesAfter, type Person, type Stage, CONTENT_NOTE,
} from "../_shared/mcp-tool-rules.ts";
import { errorResult, textResult, type ToolResult } from "../_shared/mcp-protocol.ts";
import { boardPeople, boardsEnabled, callerOf, loadBoard, type Board, type BoardContext } from "../board_administration/context.ts";
import { MUTATIONS as BOARD_MUTATIONS, READS as BOARD_READS } from "../board_administration/actions.ts";
import { type Row, type ToolContext, json, TOO_MANY, read, isResult, textOf, searched, changed, onlyTeam, withEmails } from "./context.ts";

// ---------------------------------------------------------------- boards

/** A board handler's context for the person: a GET for a read, a POST for a change, as the board function has them. */
async function boardContext(ctx: ToolContext, method: "GET" | "POST", payload: Row = {}): Promise<BoardContext | ToolResult> {
  if (!(await boardsEnabled(ctx.serviceClient))) return errorResult(BOARDS_OFF);
  return {
    request: new Request(ctx.request.url, { method, headers: ctx.request.headers }),
    serviceClient: ctx.serviceClient,
    callerId: ctx.callerId,
    caller: await callerOf(ctx.serviceClient, ctx.callerId),
    payload,
    history: (event: Omit<AdminEventInput, "actor">) => logAdminEvent(ctx.serviceClient, { actor: ctx.callerId, ...event }),
  };
}

/** A board change, run as the board function runs it. */
async function boardChange(ctx: ToolContext, action: string, payload: Row, doing: string): Promise<Row | ToolResult> {
  const board = await boardContext(ctx, "POST", payload);
  if (isResult(board)) return board;
  return read(await BOARD_MUTATIONS[action](board), doing);
}

/** A board the person can at least `need` on, as the board function reads it, or the refusal. */
async function boardFor(ctx: ToolContext, boardId: unknown, need: "view" | "comment" | "edit" | "manage"): Promise<Board | ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  const loaded = await loadBoard(board, boardId, need);
  if (!(loaded instanceof Response)) return loaded;
  const refused = await read(loaded, "read the board");
  return isResult(refused) ? refused : errorResult("Board not found.");
}

/** The teams whose boards to look through: the one asked for, else the person's (every team for a global admin). */
async function teamsOf(board: BoardContext, teamId: unknown): Promise<string[]> {
  if (typeof teamId === "string") return [teamId];
  if (!board.caller.globalAdmin) return [...board.caller.teamIds];
  const { data, error } = await board.serviceClient.from("teams").select("id").order("name").limit(100);
  if (error) throw error;
  return ((data ?? []) as Row[]).map((t) => String(t.id));
}

const cardOf = (c: Row) => ({
  cardId: c.id,
  code: c.code,
  number: c.number,
  title: c.title,
  board: c.boardName,
  boardId: c.boardId,
  stage: c.columnName,
  status: c.status,
  priority: c.priority,
  due: c.dueDate ?? null,
  people: ((c.assignees ?? []) as Row[]).map((a) => `${a.displayName} (${a.role})`),
  checklist: `${c.checklistDone}/${c.checklistTotal}`,
  comments: c.commentCount,
  link: cardLink(String(c.boardId), String(c.id)),
});

/** One board read across the teams, the cards put together. */
export async function cardsAcross(ctx: ToolContext, action: "search_cards" | "my_cards", args: ToolArgs, extra: Record<string, string>): Promise<ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  const cards: Row[] = [];
  let truncated = false;
  for (const teamId of await teamsOf(board, args.teamId)) {
    const body = await read(await BOARD_READS[action](board, new URLSearchParams({ teamId, ...extra })), "read the cards");
    if (isResult(body)) return body;
    cards.push(...((body.cards ?? []) as Row[]));
    truncated ||= body.truncated === true;
  }
  return json({ cards: cards.slice(0, 100).map(cardOf), more: truncated || cards.length > 100 });
}

export async function searchCards(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const result = await cardsAcross(ctx, "search_cards", args, { q: String(args.words) });
  if (!result.isError) await searched(ctx, `Cards: "${args.words}"`);
  return result;
}

export async function listBoards(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  const boards: Row[] = [];
  for (const teamId of await teamsOf(board, args.teamId)) {
    const body = await read(await BOARD_READS.boards(board, new URLSearchParams({ teamId })), "list the boards");
    if (isResult(body)) return body;
    boards.push(...((body.boards ?? []) as Row[]));
  }
  return json(boards.map((b) => ({ boardId: b.id, code: b.code, name: b.name, teamId: b.teamId, cards: b.cardCount, canEdit: b.canEdit, canManage: b.canManage })));
}

/** Everyone who can see a board, with the emails the caller may read: who a card or a checklist item can be given to. */
async function seers(ctx: ToolContext, board: Board): Promise<Person[]> {
  const seeing = await boardPeople(ctx.serviceClient, board);
  return withEmails(ctx, [...seeing].map(([id, name]) => ({ id, name })));
}

/** The people named, among those who can see the board, or why not. */
async function boardPersonIds(ctx: ToolContext, boardId: unknown, asked: readonly string[]): Promise<string[] | ToolResult> {
  const board = await boardFor(ctx, boardId, "view");
  if (isResult(board)) return board;
  const matched = matchPeople(await seers(ctx, board), asked, "the people who can see this board");
  return matched.ok ? matched.ids : errorResult(matched.error);
}

export async function listBoardPeople(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  // As the app's own list: someone who only reads the board has nobody to name.
  const board = await boardFor(ctx, args.boardId, "comment");
  if (isResult(board)) return board;
  // Emails only of people who share a team with the caller (withEmails leaves the others empty).
  const people = await seers(ctx, board);
  return json(boardPeopleListed(people, new Set(people.filter((p) => p.email).map((p) => p.id))));
}

/** A board's stages and labels in order, by name. */
async function stagesAndLabels(ctx: ToolContext, boardId: string): Promise<{ stages: { id: string; name: string }[]; labels: { id: string; name: string; colour: string }[] }> {
  const [columns, labels] = await Promise.all([
    ctx.serviceClient.from("board_columns").select("id, name").eq("board_id", boardId).order("pos").order("id"),
    ctx.serviceClient.from("board_labels").select("id, name, colour").eq("board_id", boardId).order("pos").order("id"),
  ]);
  if (columns.error ?? labels.error) throw columns.error ?? labels.error;
  return {
    stages: ((columns.data ?? []) as Row[]).map((c) => ({ id: String(c.id), name: String(c.name) })),
    labels: ((labels.data ?? []) as Row[]).map((l) => ({ id: String(l.id), name: String(l.name), colour: String(l.colour ?? "grey") })),
  };
}

export async function listCards(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const reading = await boardContext(ctx, "GET");
  if (isResult(reading)) return reading;
  if (!(await takeHeavyReadToken(ctx.serviceClient, ctx.callerId))) return TOO_MANY;
  const whole = await read(await BOARD_READS.board(reading, new URLSearchParams({ id: String(args.boardId) })), "read the board");
  if (isResult(whole)) return whole;
  const board = (whole.board ?? {}) as Row;
  const columns = ((board.columns ?? []) as Row[]).map((c) => ({ id: String(c.id), name: String(c.name) }));
  const labels = ((board.labels ?? []) as Row[]).map((l) => ({ id: String(l.id), name: String(l.name) }));
  const faces = (board.cards ?? []) as Row[];
  if (args.stage) {
    const stage = pickByName(columns, String(args.stage), "stage on this board");
    if (!stage.ok) return errorResult(stage.error);
  }
  if (args.label) {
    const label = pickByName(labels, String(args.label), "label on this board");
    if (!label.ok) return errorResult(label.error);
  }
  let personId: string | undefined;
  if (args.assignee) {
    if (String(args.assignee).toLowerCase() === "me") personId = ctx.callerId;
    else {
      // Anyone on a card, whether or not they still see the board.
      const onCards = new Map<string, string>();
      for (const f of faces) for (const a of (f.assignees ?? []) as Row[]) onCards.set(String(a.id), String(a.displayName ?? ""));
      const matched = matchPeople(await withEmails(ctx, [...onCards].map(([id, name]) => ({ id, name }))), [String(args.assignee)], "the people on this board's cards");
      if (!matched.ok) return errorResult(matched.error);
      personId = matched.ids[0];
    }
  }
  const stageOf = new Map(columns.map((c) => [c.id, c.name]));
  const labelOf = new Map(labels.map((l) => [l.id, l.name]));
  const listed = faces.map((f) => ({
    face: f,
    stage: stageOf.get(String(f.columnId)) ?? "",
    status: String(f.status),
    priority: String(f.priority),
    dueDate: typeof f.dueDate === "string" ? f.dueDate : null,
    personIds: ((f.assignees ?? []) as Row[]).map((a) => String(a.id)),
    labels: ((f.labelIds ?? []) as string[]).map((id) => labelOf.get(id) ?? "").filter(Boolean),
  }));
  const matching = cardsMatching(listed, {
    stage: args.stage as string | undefined, personId, label: args.label as string | undefined, status: args.status as string | undefined,
    priority: args.priority as string | undefined, dueFrom: args.dueFrom as string | undefined, dueTo: args.dueTo as string | undefined,
  });
  const offset = Number(args.offset ?? 0);
  const limit = Number(args.limit ?? 100);
  const page = matching.slice(offset, offset + limit);
  return json({
    board: board.name,
    stages: columns.map((c) => c.name),
    cards: page.map(({ face: f, stage, labels: named }) => ({
      cardId: f.id, code: f.code, number: f.number, title: f.title, stage, status: f.status, priority: f.priority, due: f.dueDate ?? null,
      people: ((f.assignees ?? []) as Row[]).map((a) => `${a.displayName} (${a.role})`), labels: named, revision: f.revision,
      checklist: `${f.checklistDone}/${f.checklistTotal}`, comments: f.commentCount,
    })),
    total: matching.length,
    nextOffset: offset + limit < matching.length ? offset + limit : null,
    // A board of more cards than one read gives is cut short.
    truncated: whole.truncated === true,
  });
}

/** A card as the person may see it, with its board's stages in order. Read through the card handler, so it is theirs to see. */
async function cardWithStages(ctx: ToolContext, cardId: string): Promise<{ card: Row; stages: { id: string; name: string }[]; labels: { id: string; name: string }[] } | ToolResult> {
  const board = await boardContext(ctx, "GET");
  if (isResult(board)) return board;
  const body = await read(await BOARD_READS.card(board, new URLSearchParams({ id: cardId })), "read the card");
  if (isResult(body)) return body;
  const card = (body.card ?? {}) as Row;
  return { card, ...(await stagesAndLabels(ctx, String(card.boardId))) };
}

export async function getCard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await cardWithStages(ctx, String(args.cardId));
  if (isResult(found)) return found;
  const { card, stages, labels } = found;
  // The card was read for the person, so its board may be named.
  const { data: boardRow, error } = await ctx.serviceClient.from("boards").select("name").eq("id", card.boardId).maybeSingle();
  if (error) throw error;
  const labelIds = (card.labelIds ?? []) as string[];
  const comments = ((card.comments ?? []) as Row[]).slice(-15);
  return json({
    note: CONTENT_NOTE,
    ...cardOf({ ...card, boardName: boardRow?.name ?? "", columnName: stages.find((s) => s.id === card.columnId)?.name ?? "" }),
    stages: stages.map((s) => s.name),
    boardLabels: labels.map((l) => l.name),
    revision: card.revision,
    labels: labels.filter((l) => labelIds.includes(l.id)).map((l) => l.name),
    description: card.description ?? "",
    checklist: ((card.checklist ?? []) as Row[]).map((k) => ({ itemId: k.id, text: k.text, done: k.done, for: k.assigneeName ?? null, due: k.dueDate ?? null })),
    comments: comments.map((c) => ({
      commentId: c.id, by: c.displayName, at: c.createdAtUtc, text: c.body, replyTo: c.parentId ?? null, resolved: !!c.resolvedAtUtc,
    })),
    olderComments: card.moreComments === true || ((card.comments ?? []) as Row[]).length > comments.length,
    createdBy: card.createdByDisplayName ?? null,
    createdAt: card.createdAtUtc ?? null,
    canComment: card.canComment === true,
    canEdit: card.canEdit === true,
  });
}

export async function addCardComment(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const body = await boardChange(ctx, "add_comment", { cardId: args.cardId, body: args.text, parentId: args.replyTo ?? null }, "add the comment");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(args.cardId), "", args.replyTo ? "Replied to a comment." : "Added a comment.");
  return json({ commentId: body.id, added: true });
}

export async function resolveCardComment(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const body = await boardChange(ctx, "resolve_comment", { id: args.commentId, resolved: args.resolved }, "resolve the comment");
  if (isResult(body)) return body;
  // The handler let the person at it, so its card may be named.
  const { data } = await ctx.serviceClient.from("board_card_comments").select("card_id").eq("id", String(args.commentId)).maybeSingle();
  await changed(ctx, "card", String(data?.card_id ?? ""), "", args.resolved ? "Resolved a comment." : "Reopened a comment.");
  return textResult(String(body.message ?? (args.resolved ? "Comment resolved." : "Comment reopened.")));
}

/** What a new card's tools are given, read once a board. */
interface NewCardBoard {
  boardId: string;
  stages: { id: string; name: string }[];
  labels: { id: string; name: string }[];
  /** Who can see the board, read when someone is first named. */
  people: Person[] | null;
  board: Board;
}

async function newCardBoard(ctx: ToolContext, boardId: string): Promise<NewCardBoard | ToolResult> {
  const board = await boardFor(ctx, boardId, "view");
  if (isResult(board)) return board;
  const { stages, labels } = await stagesAndLabels(ctx, board.id);
  if (stages.length === 0) return errorResult("This board has no stages. Add one first.");
  return { boardId: board.id, stages, labels, people: null, board };
}

/** One new card on a board read for it: made, logged and read back for its revision; or why not. */
async function makeCard(ctx: ToolContext, setup: NewCardBoard, card: ToolArgs): Promise<Row | ToolResult> {
  const stage = card.stage ? pickByName(setup.stages, String(card.stage), "stage on this board") : { ok: true as const, item: setup.stages[0] };
  if (!stage.ok) return errorResult(stage.error);
  const labels = card.labels ? pickAllByName(setup.labels, card.labels as string[], "label on this board") : { ok: true as const, items: [] };
  if (!labels.ok) return errorResult(labels.error);
  let assignees: { id: string }[] = [];
  if (card.assign) {
    setup.people ??= await seers(ctx, setup.board);
    const matched = matchPeople(setup.people, card.assign as string[], "the people who can see this board");
    if (!matched.ok) return errorResult(matched.error);
    assignees = matched.ids.map((id) => ({ id }));
  }
  const body = await boardChange(ctx, "create_card", {
    boardId: setup.boardId,
    columnId: stage.item.id,
    title: card.title,
    description: card.description ?? "",
    ...(card.priority ? { priority: card.priority } : {}),
    ...(card.status ? { status: card.status } : {}),
    ...(card.dueDate ? { dueDate: card.dueDate } : {}),
    assignees,
    labelIds: labels.items.map((l) => l.id),
    checklist: ((card.checklist ?? []) as string[]).map((text) => ({ text })),
  }, "add the card");
  if (isResult(body)) return body;
  const cardId = String(body.id);
  await changed(ctx, "card", cardId, String(card.title), `Created the card in "${stage.item.name}".`);
  const { data } = await ctx.serviceClient.from("board_cards").select("number, revision").eq("id", cardId).maybeSingle();
  return {
    cardId, code: body.code, number: data?.number ?? null, revision: data?.revision ?? 0, title: card.title, stage: stage.item.name,
    link: cardLink(setup.boardId, cardId),
  };
}

export async function createCard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const setup = await newCardBoard(ctx, String(args.boardId));
  if (isResult(setup)) return setup;
  const made = await makeCard(ctx, setup, args);
  return isResult(made) ? made : json(made);
}

export async function createCards(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const setup = await newCardBoard(ctx, String(args.boardId));
  if (isResult(setup)) return setup;
  const results: Row[] = [];
  // One at a time, each refused or made on its own, so one bad card doesn't stop the rest.
  for (const [at, card] of (args.cards as ToolArgs[]).entries()) {
    let made: Row | ToolResult;
    try {
      made = await makeCard(ctx, setup, card);
    } catch (error) {
      console.error("mcp create_cards:", error instanceof Error ? error.message : JSON.stringify(error));
      made = errorResult("Docket ran into a problem adding this card.");
    }
    results.push(isResult(made) ? { card: at + 1, title: card.title, ok: false, error: textOf(made) } : { card: at + 1, ok: true, ...made });
  }
  const failed = results.filter((r) => !r.ok).length;
  return json({ created: results.length - failed, failed, results });
}

export async function updateCard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await cardWithStages(ctx, String(args.cardId));
  if (isResult(found)) return found;
  const { card, stages, labels } = found;
  const payload: Row = { id: args.cardId, revision: args.revision };
  const said: string[] = [];
  if (args.title !== undefined) {
    payload.title = args.title;
    said.push("title");
  }
  if (args.description !== undefined) {
    payload.description = args.description;
    said.push("description");
  }
  if (args.priority !== undefined) {
    payload.priority = args.priority;
    said.push(`priority to ${args.priority}`);
  }
  if (args.status !== undefined) {
    payload.status = args.status;
    said.push(`status to ${String(args.status).replace("_", " ")}`);
  }
  if (args.dueDate !== undefined) {
    payload.dueDate = args.dueDate === "none" ? null : args.dueDate;
    said.push(args.dueDate === "none" ? "cleared the due date" : `due date to ${args.dueDate}`);
  }
  if (args.stage !== undefined) {
    const stage = pickByName(stages, String(args.stage), "stage on this board");
    if (!stage.ok) return errorResult(stage.error);
    payload.columnId = stage.item.id;
    said.push(`moved to "${stage.item.name}"`);
  }
  if (args.addLabels !== undefined || args.removeLabels !== undefined) {
    const adding = args.addLabels ? pickAllByName(labels, args.addLabels as string[], "label on this board") : { ok: true as const, items: [] };
    if (!adding.ok) return errorResult(adding.error);
    const removing = args.removeLabels ? pickAllByName(labels, args.removeLabels as string[], "label on this board") : { ok: true as const, items: [] };
    if (!removing.ok) return errorResult(removing.error);
    const off = removing.items.map((l) => l.id);
    const kept = ((card.labelIds ?? []) as string[]).filter((id) => !off.includes(id));
    payload.labelIds = [...kept, ...adding.items.map((l) => l.id).filter((id) => !kept.includes(id))];
    if (adding.items.length) said.push(`added the labels ${adding.items.map((l) => `"${l.name}"`).join(", ")}`);
    if (removing.items.length) said.push(`took off the labels ${removing.items.map((l) => `"${l.name}"`).join(", ")}`);
  }
  if (args.assign !== undefined || args.unassign !== undefined) {
    const current = ((card.assignees ?? []) as Row[]).map((a) => ({ id: String(a.id), name: String(a.displayName ?? ""), role: String(a.role ?? "responsible") }));
    let joining: string[] = [];
    if (args.assign) {
      const ids = await boardPersonIds(ctx, card.boardId, args.assign as string[]);
      if (isResult(ids)) return ids;
      joining = ids.filter((id) => !current.some((c) => c.id === id));
    }
    let leaving: string[] = [];
    if (args.unassign) {
      const matched = matchPeople(await withEmails(ctx, current), args.unassign as string[], "the people on this card");
      if (!matched.ok) return errorResult(matched.error);
      leaving = matched.ids;
    }
    // The people whole, as the app sends them: everyone staying keeps their part, the new ones are responsible.
    payload.assignees = [...current.filter((c) => !leaving.includes(c.id)).map((c) => ({ id: c.id, role: c.role })), ...joining.map((id) => ({ id }))];
    if (joining.length) said.push(`put ${joining.length} ${joining.length === 1 ? "person" : "people"} on it`);
    if (leaving.length) said.push(`took ${leaving.length} ${leaving.length === 1 ? "person" : "people"} off it`);
  }
  const body = await boardChange(ctx, "update_card", payload, "save the card");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(args.cardId), String(args.title ?? card.title ?? ""), `Changed the card: ${said.join(", ")}.`);
  const { data } = await ctx.serviceClient.from("board_cards").select("revision").eq("id", String(args.cardId)).maybeSingle();
  return json({ cardId: args.cardId, saved: true, revision: data?.revision ?? null, link: cardLink(String(card.boardId), String(args.cardId)) });
}

// ---------------------------------------------------------------- checklists

export async function addChecklistItem(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  let assigneeId: string | null = null;
  if (args.assign) {
    const found = await cardWithStages(ctx, String(args.cardId));
    if (isResult(found)) return found;
    const ids = await boardPersonIds(ctx, found.card.boardId, [String(args.assign)]);
    if (isResult(ids)) return ids;
    assigneeId = ids[0];
  }
  const body = await boardChange(ctx, "add_check_item", { cardId: args.cardId, text: args.text, assigneeId, dueDate: args.dueDate ?? null }, "add the checklist item");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(args.cardId), "", `Added "${args.text}" to the checklist.`);
  return json({ itemId: body.id, added: true });
}

/** The card a checklist item is on, read as the person: so an item on a card they can't see is not there. */
async function itemCard(ctx: ToolContext, itemId: string): Promise<{ card: Row; text: string } | ToolResult> {
  const missing = errorResult("Checklist item not found. Use get_card to find the items of a card.");
  const { data, error } = await ctx.serviceClient.from("board_card_checks").select("card_id, text").eq("id", itemId).maybeSingle();
  if (error) throw error;
  if (!data) return missing;
  const found = await cardWithStages(ctx, String(data.card_id));
  return isResult(found) ? missing : { card: found.card, text: String(data.text) };
}

export async function updateChecklistItem(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const item = await itemCard(ctx, String(args.itemId));
  if (isResult(item)) return item;
  const payload: Row = { id: args.itemId };
  const what: string[] = [];
  if (args.done !== undefined) {
    payload.done = args.done;
    what.push(args.done ? "ticked it" : "unticked it");
  }
  if (args.text !== undefined) {
    payload.text = args.text;
    what.push(`renamed it to "${args.text}"`);
  }
  if (args.assign !== undefined) {
    if (String(args.assign).toLowerCase() === "none") payload.assigneeId = null;
    else {
      const ids = await boardPersonIds(ctx, item.card.boardId, [String(args.assign)]);
      if (isResult(ids)) return ids;
      payload.assigneeId = ids[0];
    }
    what.push(payload.assigneeId ? "gave it to someone" : "gave it to nobody");
  }
  if (args.dueDate !== undefined) {
    payload.dueDate = args.dueDate === "none" ? null : args.dueDate;
    what.push(args.dueDate === "none" ? "cleared its due date" : `due date to ${args.dueDate}`);
  }
  const body = await boardChange(ctx, "update_check_item", payload, "save the checklist item");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(item.card.id), String(item.card.title ?? ""), `Checklist item "${item.text}": ${what.join(", ")}.`);
  return json({ itemId: args.itemId, saved: true });
}

export async function removeChecklistItem(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const item = await itemCard(ctx, String(args.itemId));
  if (isResult(item)) return item;
  const body = await boardChange(ctx, "remove_check_item", { id: args.itemId }, "remove the checklist item");
  if (isResult(body)) return body;
  await changed(ctx, "card", String(item.card.id), String(item.card.title ?? ""), `Took "${item.text}" off the checklist.`);
  return json({ itemId: args.itemId, removed: true });
}

// ---------------------------------------------------------------- setting boards up

export async function createBoard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  // The team is the client's or engagement's when one is given; the handler checks the person sees it.
  let teamId: string | ToolResult | null = args.teamId ? String(args.teamId) : null;
  if (!teamId && (args.engagementId || args.clientId)) {
    // One the person can't see reads as not there, as the board handler says, never as a team they don't run.
    const place = await placeFor(ctx.serviceClient, ctx.callerId, args.engagementId ? "engagement" : "client", String(args.engagementId ?? args.clientId));
    if (!place?.seen) return errorResult(args.engagementId ? "Engagement not found." : "Client not found.");
    const { data, error } = args.engagementId
      ? await ctx.serviceClient.from("engagements").select("team_id").eq("id", String(args.engagementId)).maybeSingle()
      : await ctx.serviceClient.from("clients").select("team_id").eq("id", String(args.clientId)).maybeSingle();
    if (error) throw error;
    if (!data) return errorResult(args.engagementId ? "Engagement not found." : "Client not found.");
    teamId = String(data.team_id);
  }
  teamId ??= await onlyTeam(ctx);
  if (isResult(teamId)) return teamId;
  const body = await boardChange(ctx, "create_board", { teamId, name: args.name, clientId: args.clientId ?? null, engagementId: args.engagementId ?? null }, "add the board");
  if (isResult(body)) return body;
  const boardId = String(body.id ?? body.boardId ?? "");
  await changed(ctx, "board", boardId, String(args.name), "Created the board.");
  return json({ boardId, code: body.code ?? null, name: args.name, teamId });
}

export async function updateBoard(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const board = await boardFor(ctx, args.boardId, "manage");
  if (isResult(board)) return board;
  const body = await boardChange(ctx, "update_board", { id: board.id, name: args.name }, "save the board");
  if (isResult(body)) return body;
  await changed(ctx, "board", board.id, String(args.name), args.name !== board.name ? `Changed the board: renamed it from "${board.name}".` : "Saved the board as it was.");
  return json({ boardId: board.id, name: args.name, saved: true });
}

/** A board's stages as they stand, for the person who manages it. */
async function stagesOf(ctx: ToolContext, boardId: unknown): Promise<{ board: Board; stages: Stage[] } | ToolResult> {
  const board = await boardFor(ctx, boardId, "manage");
  if (isResult(board)) return board;
  const { data, error } = await ctx.serviceClient.from("board_columns").select("id, name, done, card_limit, limit_holds").eq("board_id", board.id).order("pos").order("id");
  if (error) throw error;
  const stages = ((data ?? []) as Row[]).map((c) => ({
    id: String(c.id), name: String(c.name), done: c.done === true, limit: typeof c.card_limit === "number" ? c.card_limit : null, limitHolds: c.limit_holds === true,
  }));
  return { board, stages };
}

/** The stages saved whole, as the app saves them: every one kept, so none is ever removed here. */
async function saveStages(ctx: ToolContext, board: Board, stages: Stage[], what: string): Promise<ToolResult> {
  const body = await boardChange(ctx, "save_board_columns", { id: board.id, columns: stages }, "save the stages");
  if (isResult(body)) return body;
  await changed(ctx, "board", board.id, board.name, what);
  return json({ boardId: board.id, stages: stages.map((s) => ({ name: s.name, done: s.done, limit: s.limit, limitHolds: s.limitHolds })) });
}

export async function addStage(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await stagesOf(ctx, args.boardId);
  if (isResult(found)) return found;
  const next = stagesAfter(found.stages, null, {
    name: String(args.name), position: args.position as number | undefined, done: args.done as boolean | undefined,
    limit: args.limit as number | undefined, limitHolds: args.limitHolds as boolean | undefined,
  });
  return saveStages(ctx, found.board, next, `Added the stage "${args.name}".`);
}

export async function updateStage(ctx: ToolContext, args: ToolArgs): Promise<ToolResult> {
  const found = await stagesOf(ctx, args.boardId);
  if (isResult(found)) return found;
  const stage = pickByName(found.stages, String(args.stage), "stage on this board");
  if (!stage.ok) return errorResult(stage.error);
  const next = stagesAfter(found.stages, found.stages.indexOf(stage.item), {
    name: args.name as string | undefined, position: args.position as number | undefined, done: args.done as boolean | undefined,
    limit: args.limit as number | undefined, limitHolds: args.limitHolds as boolean | undefined,
  });
  return saveStages(ctx, found.board, next, `Changed the stage "${stage.item.name}".`);
}

/** The labels saved whole, as the app saves them: every one kept, so none comes off a card here. */
async function saveLabels(ctx: ToolContext, args: ToolArgs, change: (labels: { id?: string; name: string; colour: string }[]) => string | ToolResult): Promise<ToolResult> {
  const board = await boardFor(ctx, args.boardId, "manage");
  if (isResult(board)) return board;
  const labels: { id?: string; name: string; colour: string }[] = (await stagesAndLabels(ctx, board.id)).labels;
  const what = change(labels);
  if (isResult(what)) return what;
  const body = await boardChange(ctx, "save_board_labels", { id: board.id, labels }, "save the labels");
  if (isResult(body)) return body;
  await changed(ctx, "board", board.id, board.name, what);
  return json({ boardId: board.id, labels: labels.map((l) => ({ name: l.name, colour: l.colour })) });
}

export const createLabel = (ctx: ToolContext, args: ToolArgs) =>
  saveLabels(ctx, args, (labels) => {
    labels.push({ name: String(args.name), colour: String(args.colour ?? "grey") });
    return `Added the label "${args.name}".`;
  });

export const updateLabel = (ctx: ToolContext, args: ToolArgs) =>
  saveLabels(ctx, args, (labels) => {
    const label = pickByName(labels, String(args.label), "label on this board");
    if (!label.ok) return errorResult(label.error);
    const was = label.item.name;
    if (args.name) label.item.name = String(args.name);
    if (args.colour) label.item.colour = String(args.colour);
    return `Changed the label "${was}".`;
  });
