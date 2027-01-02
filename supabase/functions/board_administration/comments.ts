import { internalError, jsonResponse } from "../_shared/http.ts";
import { isUuid } from "../_shared/validation.ts";
import { buildDisplayNameMap } from "../_shared/display-names.ts";
import { selectForIds } from "../_shared/paging.ts";
import { COMMENT_THREADS, levelRefusal, MAX_COMMENTS, mayDeleteComment, mayEditComment, type BoardLevel } from "../_shared/boards.ts";
import { parseBefore, parseComment, parseMentionIds, threadOf, threadPage } from "../_shared/board-cards.ts";
import { writeAudit } from "../_shared/audit.ts";
import { audited } from "../_shared/audit-guard.ts";
import { commentDeletedText, commentEditedText } from "../_shared/board-audit.ts";
import { cardEntry, loadCard, strings, touchCard, type Board, type BoardContext, type Row } from "./context.ts";
import { cardRefusal, unseenRefusal } from "./cards.ts";

// Cards' comments: reading a card's threads, and adding, changing, resolving and deleting a comment.

// ---------------------------------------------------------------- reading comments

const COMMENT_COLUMNS = "id, author, body, created_at, edited_at, resolved_at, resolved_by, parent_id, mentions";
// A card could have 500 comments once, and one from then still shows all the replies it has.
const MOST_REPLIES = 500;

/**
 * One page of a card's comments: its latest threads (a first comment with all its replies), or the ones
 * before `before`, oldest first, and whether there are older ones still. Throws on a read error.
 */
export async function readThreads(ctx: BoardContext, cardId: string, before: string | null): Promise<{ rows: Row[]; more: boolean }> {
  const { serviceClient } = ctx;
  let firsts = serviceClient.from("board_card_comments").select(COMMENT_COLUMNS).eq("card_id", cardId).is("parent_id", null);
  if (before) firsts = firsts.lt("created_at", before);
  // Read newest first, one more than a page, to know whether there are more.
  const { data, error } = await firsts.order("created_at", { ascending: false }).order("id").limit(COMMENT_THREADS + 1);
  if (error) throw error;
  const page = threadPage((data ?? []) as Row[]);
  if (page.threads.length === 0) return { rows: [], more: false };
  const replies = await serviceClient.from("board_card_comments").select(COMMENT_COLUMNS)
    .in("parent_id", page.threads.map((t) => String(t.id))).order("created_at").order("id").limit(MOST_REPLIES);
  if (replies.error) throw replies.error;
  // One list, oldest first: a first comment is always older than its replies.
  const rows = [...page.threads, ...((replies.data ?? []) as Row[])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  return { rows, more: page.more };
}

/** The people comments mention whose profile is still here: someone who has gone is left out. Throws on a read error. */
export async function mentionedHere(ctx: BoardContext, comments: readonly Row[]): Promise<Set<string>> {
  const mentioned = [...new Set(comments.flatMap((c) => strings(c.mentions)))];
  const here = await selectForIds(mentioned, (chunk) => ctx.serviceClient.from("profiles").select("id").in("id", chunk).order("id"));
  if (here.error) throw here.error;
  return new Set(here.data.map((p) => String(p.id)));
}

/** Comments as the app is sent them. */
export function shownComments(comments: readonly Row[], names: ReadonlyMap<string, string>, stillHere: ReadonlySet<string>, callerId: string) {
  const nameOf = (id: unknown) => (typeof id === "string" ? (names.get(id) ?? "Unknown") : "Unknown");
  return comments.map((c) => ({
    id: c.id,
    personId: c.author ?? null,
    displayName: nameOf(c.author),
    body: c.body,
    createdAtUtc: c.created_at,
    editedAtUtc: c.edited_at ?? null,
    resolvedAtUtc: c.resolved_at ?? null,
    resolvedByDisplayName: c.resolved_at ? nameOf(c.resolved_by) : null,
    // The first comment of its thread, which is always sent with it; null for a first comment.
    parentId: typeof c.parent_id === "string" ? c.parent_id : null,
    mentions: strings(c.mentions).filter((id) => stillHere.has(id)).map((id) => ({ id, displayName: names.get(id) ?? "Unknown" })),
    mine: c.author === callerId,
  }));
}

/** Everyone a page of comments names: who wrote and resolved them, and who they mention. */
export const commentPeople = (comments: readonly Row[], stillHere: ReadonlySet<string>) =>
  [...comments.flatMap((c) => [c.author, c.resolved_by]).filter((id): id is string => typeof id === "string"), ...stillHere];

/**
 * GET ?action=card_comments&id=<card>&before=<createdAtUtc of the oldest thread shown>: the 30 threads
 * before that one, shaped and ordered as the card read gives them, and whether there are older ones still.
 */
export async function readCardComments(ctx: BoardContext, params: URLSearchParams): Promise<Response> {
  const { request, serviceClient, callerId } = ctx;
  const loaded = await loadCard(ctx, params.get("id"), "view");
  if (loaded instanceof Response) return loaded;
  const before = parseBefore(params.get("before"));
  if (!before.ok) return jsonResponse({ error: before.error }, request, 400);
  try {
    const threads = await readThreads(ctx, String(loaded.card.id), before.before);
    const stillHere = await mentionedHere(ctx, threads.rows);
    const names = await buildDisplayNameMap(serviceClient, commentPeople(threads.rows, stillHere));
    return jsonResponse({ comments: shownComments(threads.rows, names, stillHere, callerId), moreComments: threads.more }, request);
  } catch (error) {
    return internalError(request, error, "card comments");
  }
}

// ---------------------------------------------------------------- comments

const RESOLVED_THREAD = "Reopen this comment before changing it.";

/** Whether a comment is resolved, by id. Throws on a read error. */
async function isResolved(ctx: BoardContext, commentId: string): Promise<boolean> {
  const { data, error } = await ctx.serviceClient.from("board_card_comments").select("resolved_at").eq("id", commentId).maybeSingle();
  if (error) throw error;
  return !!data?.resolved_at;
}

/**
 * POST { cardId, body, parentId?, mentionIds? }: a comment on a card, by the caller, who may at least
 * comment on the board. With parentId it is a reply, kept under that thread's first comment, and not while
 * the thread is resolved. mentionIds is the people it mentions, who must be able to see the board; nobody
 * is told. The database counts the card's comments as it saves.
 */
export const addComment = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.cardId, "comment");
  if (loaded instanceof Response) return loaded;
  const comment = parseComment(payload.body);
  if (!comment.ok) return jsonResponse({ error: comment.error }, request, 400);
  const mentions = parseMentionIds(payload.mentionIds);
  if (!mentions.ok) return jsonResponse({ error: mentions.error }, request, 400);
  const cardId = String(loaded.card.id);
  let parentId: string | null = null;
  if (payload.parentId !== undefined && payload.parentId !== null && payload.parentId !== "") {
    const elsewhere = () => jsonResponse({ error: "That comment is not on this card." }, request, 400);
    if (!isUuid(payload.parentId)) return elsewhere();
    try {
      const { data: parent, error } = await serviceClient.from("board_card_comments").select("id, card_id, parent_id, resolved_at").eq("id", payload.parentId).maybeSingle();
      if (error) throw error;
      if (!parent || parent.card_id !== cardId) return elsewhere();
      parentId = threadOf({ id: String(parent.id), parentId: typeof parent.parent_id === "string" ? parent.parent_id : null });
      if (parentId === parent.id ? !!parent.resolved_at : await isResolved(ctx, parentId)) {
        return jsonResponse({ error: "Reopen this comment before replying." }, request, 409);
      }
    } catch (error) {
      return internalError(request, error, "read comment");
    }
  }
  const unseen = await unseenRefusal(ctx, loaded.board, mentions.ids ?? []);
  if (unseen) return unseen;
  const { data, error } = await serviceClient.rpc("add_board_comment", {
    p_card: cardId, p_author: callerId, p_body: comment.body, p_parent: parentId, p_mentions: mentions.ids ?? [], p_max: MAX_COMMENTS,
  });
  if (error) return (await cardRefusal(ctx, error)) ?? internalError(request, error, "add comment");
  await writeAudit(serviceClient, cardEntry(ctx, loaded.card, loaded.board, "card_commented", parentId ? "Reply" : null));
  return jsonResponse({ id: data, message: "Comment added." }, request);
};

/** A comment and its card, for a caller who must at least view, comment on or edit the board, or the response that refuses them. */
async function loadComment(ctx: BoardContext, id: unknown, need: BoardLevel): Promise<{ comment: Row; card: Row; board: Board } | Response> {
  const { request, serviceClient } = ctx;
  if (!isUuid(id)) return jsonResponse({ error: "Invalid comment." }, request, 400);
  const { data, error } = await serviceClient.from("board_card_comments").select("id, card_id, author, body, resolved_at, parent_id, mentions").eq("id", id).maybeSingle();
  if (error) return internalError(request, error, "read comment");
  const missing = () => jsonResponse({ error: "Comment not found." }, request, 404);
  if (!data) return missing();
  const loaded = await loadCard(ctx, data.card_id, need);
  if (loaded instanceof Response) return loaded.status === 404 ? missing() : loaded;
  return { comment: data as Row, ...loaded };
}

/**
 * POST { id, body, mentionIds? }: changes what a comment says, and who it mentions when mentionIds is sent
 * (an empty list is nobody). Only its author, while they may comment on the board, and not while it, or the
 * first comment of its thread, is resolved.
 */
export const updateComment = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadComment(ctx, payload.id, "view");
  if (loaded instanceof Response) return loaded;
  const { comment, card, board } = loaded;
  if (!mayEditComment(board.level, typeof comment.author === "string" ? comment.author : null, callerId)) {
    const own = comment.author === callerId;
    return jsonResponse({ error: own ? levelRefusal(board.level, "comment") : "You can only edit your own comments." }, request, 403);
  }
  try {
    // A reply is closed with its thread.
    const closed = typeof comment.parent_id === "string" ? await isResolved(ctx, comment.parent_id) : !!comment.resolved_at;
    if (closed) return jsonResponse({ error: RESOLVED_THREAD }, request, 409);
  } catch (error) {
    return internalError(request, error, "read comment");
  }
  const parsed = parseComment(payload.body);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, request, 400);
  const mentions = parseMentionIds(payload.mentionIds);
  if (!mentions.ok) return jsonResponse({ error: mentions.error }, request, 400);
  const before = strings(comment.mentions);
  const sent = mentions.ids;
  const mentionsChanged = sent !== undefined && (sent.length !== before.length || sent.some((id) => !before.includes(id)));
  // The same words and the same people again are not an edit.
  if (parsed.body === comment.body && !mentionsChanged) return jsonResponse({ message: "Comment saved." }, request);
  // Someone mentioned already stays, as someone on a card does: only the new ones must see the board.
  const unseen = await unseenRefusal(ctx, board, (sent ?? []).filter((id) => !before.includes(id)));
  if (unseen) return unseen;
  const { error } = await serviceClient.from("board_card_comments")
    .update({ body: parsed.body, ...(sent ? { mentions: sent } : {}), edited_at: new Date().toISOString() }).eq("id", comment.id);
  if (error) return internalError(request, error, "update comment");
  await touchCard(ctx, String(card.id));
  await writeAudit(serviceClient, cardEntry(ctx, card, board, "card_comment_edited", commentEditedText(typeof comment.parent_id === "string", mentionsChanged)));
  return jsonResponse({ message: "Comment saved." }, request);
};

/**
 * POST { id, resolved }: resolves a thread's first comment (true) or reopens it (false), for anyone who may
 * change the board's cards. The state it already has changes nothing. A reply is never resolved by itself.
 */
export const resolveComment = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadComment(ctx, payload.id, "edit");
  if (loaded instanceof Response) return loaded;
  const { comment, card, board } = loaded;
  if (typeof payload.resolved !== "boolean") return jsonResponse({ error: "resolved must be true or false." }, request, 400);
  if (comment.parent_id) return jsonResponse({ error: "Only the first comment of a thread can be resolved." }, request, 400);
  const message = payload.resolved ? "Comment resolved." : "Comment reopened.";
  if (payload.resolved === !!comment.resolved_at) return jsonResponse({ message }, request);
  const { error } = await serviceClient.from("board_card_comments")
    .update({ resolved_at: payload.resolved ? new Date().toISOString() : null, resolved_by: payload.resolved ? callerId : null }).eq("id", comment.id);
  if (error) return internalError(request, error, "resolve comment");
  await touchCard(ctx, String(card.id));
  const mine = comment.author === callerId ? "Their own comment" : "Someone else's comment";
  await writeAudit(serviceClient, cardEntry(ctx, card, board, payload.resolved ? "card_comment_resolved" : "card_comment_reopened", mine));
  return jsonResponse({ message }, request);
};

/**
 * POST { id }: deletes a comment, and with a thread's first comment its replies. Your own while you may
 * comment on the board, or any on a board you manage.
 */
export const deleteComment = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadComment(ctx, payload.id, "view");
  if (loaded instanceof Response) return loaded;
  const { comment, card, board } = loaded;
  if (!mayDeleteComment(board.level, typeof comment.author === "string" ? comment.author : null, callerId)) {
    const own = comment.author === callerId;
    return jsonResponse({ error: own ? levelRefusal(board.level, "comment") : "You can only delete your own comments." }, request, 403);
  }
  // Counted first, for the log: they go with it.
  const { count, error: countError } = await serviceClient.from("board_card_comments").select("id", { count: "exact", head: true }).eq("parent_id", comment.id);
  if (countError) return internalError(request, countError, "count replies");
  // A delete is in the audit log before it happens.
  const entry = cardEntry(ctx, card, board, "card_comment_deleted", commentDeletedText(comment.author === callerId, count ?? 0));
  const failed = await audited(serviceClient, request, entry, async () => {
    const { error } = await serviceClient.from("board_card_comments").delete().eq("id", comment.id);
    return error ? internalError(request, error, "delete comment") : null;
  });
  if (failed) return failed;
  await touchCard(ctx, String(card.id));
  return jsonResponse({ message: "Comment deleted." }, request);
};

/**
 * POST { cardId }: the caller has read the card's comments, as of now. Anyone who can see the card may say
 * so, on an archived card too. It is theirs alone: no audit line, and nobody else's app is told.
 */
export const markCommentsRead = async (ctx: BoardContext): Promise<Response> => {
  const { request, serviceClient, callerId, payload } = ctx;
  const loaded = await loadCard(ctx, payload.cardId, "view", { archivedOk: true, anyBoard: true });
  if (loaded instanceof Response) return loaded;
  const { error } = await serviceClient.from("board_card_reads")
    .upsert({ card_id: loaded.card.id, profile_id: callerId, read_at: new Date().toISOString() }, { onConflict: "card_id,profile_id" });
  if (error) return internalError(request, error, "mark comments read");
  return jsonResponse({ message: "Comments marked as read." }, request);
};
