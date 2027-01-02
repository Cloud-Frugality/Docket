// Boards: what a card, its checklist and its comments may hold.
// No database here, so the tests run this file.
import { asRow, COMMENT_THREADS, id, line, lines, MAX_ASSIGNEES, MAX_BOARD_TEXT, MAX_CARD_FILES, MAX_CARD_TITLE, MAX_CHECK_ITEMS, MAX_CHECK_TEXT, MAX_MENTIONS, no, type Raw, type Refused } from "./boards.ts";
import { isIsoDateString } from "./validation.ts";

/** A copy's title: "Copy of <title>", cut to the longest a title can be. */
export function copyTitle(title: string): string {
  return `Copy of ${title}`.slice(0, MAX_CARD_TITLE).trimEnd();
}

/**
 * The time the news read is asked from, as sent, or null when there is none or it is not a time. As sent,
 * to the microsecond the database keeps: it is the `nowUtc` an earlier read gave.
 */
export function parseSince(raw: unknown): string | null {
  // A plus sign the app did not escape arrives as a space.
  const sent = typeof raw === "string" ? raw.trim().replace(/ (\d{2}:\d{2})$/, "+$1") : "";
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(sent) && !Number.isNaN(Date.parse(sent)) ? sent : null;
}

/** The caller's day as sent (YYYY-MM-DD), or `fallback` when there is none or it is not a day. */
export function parseToday(raw: unknown, fallback: string): string {
  return isIsoDateString(raw) ? raw.trim() : fallback;
}

// ---------------------------------------------------------------- cards

/** How far along a card is. Its own, whatever column the card is in: moving it to the Done column changes nothing here. */
export const CARD_STATUSES = ["not_started", "in_progress", "blocked", "completed"] as const;
export type CardStatus = (typeof CARD_STATUSES)[number];
export const DEFAULT_CARD_STATUS: CardStatus = "not_started";

/** How much a card matters. */
export const CARD_PRIORITIES = ["low", "medium", "important", "urgent"] as const;
export type CardPriority = (typeof CARD_PRIORITIES)[number];
export const DEFAULT_CARD_PRIORITY: CardPriority = "medium";

export const isCardStatus = (value: unknown): value is CardStatus => (CARD_STATUSES as readonly unknown[]).includes(value);
export const isCardPriority = (value: unknown): value is CardPriority => (CARD_PRIORITIES as readonly unknown[]).includes(value);

/** The part a person on a card has in it. Any number may be responsible, none included. */
export const CARD_ROLES = ["responsible", "accountable", "consulted", "informed", "involved"] as const;
export type CardRole = (typeof CARD_ROLES)[number];
export const DEFAULT_CARD_ROLE: CardRole = "responsible";

export const isCardRole = (value: unknown): value is CardRole => (CARD_ROLES as readonly unknown[]).includes(value);

/**
 * The people on a card in the order it shows them: whoever is responsible first, then the rest, each lot by
 * when they were added and then by name.
 */
export function orderAssignees<T extends { role: string; addedAt: string; displayName: string }>(people: readonly T[]): T[] {
  const first = (person: T) => (person.role === DEFAULT_CARD_ROLE ? 0 : 1);
  return [...people].sort((a, b) =>
    first(a) - first(b) || Date.parse(a.addedAt) - Date.parse(b.addedAt) || a.displayName.localeCompare(b.displayName));
}

/** What a card save sent. A key not sent is absent, and left as it is. */
export interface CardInput {
  title?: string;
  description?: string;
  /** Null clears it. */
  dueDate?: string | null;
  assigneeIds?: string[];
  /**
   * The part of each person `assignees` named, by id. A person in assigneeIds with none here is responsible
   * when new to the card, and keeps the role they have when already on it.
   */
  roles?: Record<string, CardRole>;
  labelIds?: string[];
  status?: CardStatus;
  priority?: CardPriority;
}

/** A list of ids as sent, each once, or null when it is not one. */
function idList(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = raw.map(id);
  return ids.some((value) => value === null) ? null : [...new Set(ids as string[])];
}

/**
 * A card as sent, or why it can't be saved. Creating, the title is required and the rest starts empty, with
 * the usual status and priority; changing, only what is sent is read. `labelIds` is the board's labels. The
 * people come as `assignees` ([{ id, role }], a role left out being responsible) or as the older
 * `assigneeIds`, which says nothing of roles; when both are sent, `assignees` is the one read.
 */
export function parseCard(payload: Raw, labelIds: readonly string[], creating: boolean): { ok: true; card: CardInput } | Refused {
  const card: CardInput = {};
  if (creating || payload.title !== undefined) {
    const title = line(payload.title);
    if (!title) return no("A card needs a title.");
    if (title.length > MAX_CARD_TITLE) return no(`A card's title must be ${MAX_CARD_TITLE} characters or fewer.`);
    card.title = title;
  }
  if (creating || payload.description !== undefined) {
    const description = lines(payload.description);
    if (description.length > MAX_BOARD_TEXT) return no(`Description must be ${MAX_BOARD_TEXT.toLocaleString("en-GB")} characters or fewer.`);
    card.description = description;
  }
  if (creating || payload.dueDate !== undefined) {
    const sent = payload.dueDate;
    if (sent === undefined || sent === null || sent === "") card.dueDate = null;
    else if (isIsoDateString(sent)) card.dueDate = sent.trim();
    else return no("The due date must be a date.");
  }
  if (payload.assignees !== undefined && payload.assignees !== null) {
    if (!Array.isArray(payload.assignees)) return no("assignees must be a list of people.");
    const roles: Record<string, CardRole> = {};
    for (const item of payload.assignees) {
      const row = asRow(item);
      const person = id(row.id);
      if (!person) return no("assignees must be a list of people.");
      if (person in roles) return no("A person can be on a card only once.");
      const role = row.role ?? DEFAULT_CARD_ROLE;
      if (!isCardRole(role)) return no("role must be responsible, accountable, consulted, informed or involved.");
      roles[person] = role;
    }
    if (Object.keys(roles).length > MAX_ASSIGNEES) return no(`A card can have at most ${MAX_ASSIGNEES} people on it.`);
    card.assigneeIds = Object.keys(roles);
    card.roles = roles;
  } else if (creating || payload.assigneeIds !== undefined) {
    const people = idList(payload.assigneeIds ?? []);
    if (!people) return no("assigneeIds must be a list of people.");
    if (people.length > MAX_ASSIGNEES) return no(`A card can have at most ${MAX_ASSIGNEES} people on it.`);
    card.assigneeIds = people;
  }
  if (creating || payload.labelIds !== undefined) {
    const labels = idList(payload.labelIds ?? []);
    if (!labels) return no("labelIds must be a list of labels.");
    if (labels.some((label) => !labelIds.includes(label))) return no("A label on the card is not one of this board's.");
    card.labelIds = labels;
  }
  // A card always has both, so null is read as not sent.
  const status = payload.status ?? undefined;
  if (status !== undefined && !isCardStatus(status)) return no("status must be not_started, in_progress, blocked or completed.");
  if (creating || status !== undefined) card.status = status ?? DEFAULT_CARD_STATUS;
  const priority = payload.priority ?? undefined;
  if (priority !== undefined && !isCardPriority(priority)) return no("priority must be low, medium, important or urgent.");
  if (creating || priority !== undefined) card.priority = priority ?? DEFAULT_CARD_PRIORITY;
  return { ok: true, card };
}

/**
 * Where in its column a card goes, from 0: null (nothing sent) is the end. The database puts anything past
 * the end at the end, so a list that has changed since the app drew it still takes the card.
 */
export function parseIndex(raw: unknown): { ok: true; index: number | null } | Refused {
  if (raw === undefined || raw === null || raw === "") return { ok: true, index: null };
  const index = Number(raw);
  if (typeof raw === "boolean" || !Number.isInteger(index) || index < 0 || index > 1_000_000) return no("index must be a whole number from 0.");
  return { ok: true, index };
}

/**
 * The revision a card save was made against, as sent: null when none was, which saves whatever has happened
 * since, as before there were revisions.
 */
export function parseRevision(raw: unknown): { ok: true; revision: number | null } | Refused {
  if (raw === undefined || raw === null || raw === "") return { ok: true, revision: null };
  const revision = Number(raw);
  if (typeof raw === "boolean" || !Number.isInteger(revision) || revision < 0) return no("revision must be a whole number.");
  return { ok: true, revision };
}

/** The people a card save adds. Only they must be able to see the board: someone on the card already stays. */
export function joiningAssignees(sent: readonly string[], current: readonly string[]): string[] {
  return sent.filter((person) => !current.includes(person));
}

/** A checklist item's text, or why not. */
export function parseCheckText(raw: unknown): { ok: true; text: string } | Refused {
  const text = line(raw);
  if (!text) return no("A checklist item needs some text.");
  if (text.length > MAX_CHECK_TEXT) return no(`A checklist item must be ${MAX_CHECK_TEXT} characters or fewer.`);
  return { ok: true, text };
}

/**
 * Who a checklist item is for and the day it is due, as sent, or why not. Only what is sent comes back; null
 * (or nothing typed) clears it.
 */
export function parseCheckDetails(payload: Raw): { ok: true; assigneeId?: string | null; dueDate?: string | null } | Refused {
  const details: { ok: true; assigneeId?: string | null; dueDate?: string | null } = { ok: true };
  const empty = (value: unknown) => value === null || value === "";
  if (payload.assigneeId !== undefined) {
    const person = empty(payload.assigneeId) ? null : id(payload.assigneeId);
    if (!empty(payload.assigneeId) && !person) return no("assigneeId must be a person.");
    details.assigneeId = person;
  }
  if (payload.dueDate !== undefined) {
    if (empty(payload.dueDate)) details.dueDate = null;
    else if (isIsoDateString(payload.dueDate)) details.dueDate = payload.dueDate.trim();
    else return no("The due date must be a date.");
  }
  return details;
}

/** One item of the checklist a new card starts with. */
export interface NewCheckItem {
  text: string;
  assigneeId: string | null;
  dueDate: string | null;
}

/** The checklist a new card starts with, as sent ([{ text, assigneeId?, dueDate? }]), in order, or why not. None sent is none. */
export function parseChecklist(raw: unknown): { ok: true; items: NewCheckItem[] } | Refused {
  if (raw === undefined || raw === null) return { ok: true, items: [] };
  if (!Array.isArray(raw)) return no("checklist must be a list of items.");
  if (raw.length > MAX_CHECK_ITEMS) return no(`A card can have at most ${MAX_CHECK_ITEMS} checklist items.`);
  const items: NewCheckItem[] = [];
  for (const item of raw) {
    const row = asRow(item);
    const text = parseCheckText(row.text);
    if (!text.ok) return text;
    const details = parseCheckDetails(row);
    if (!details.ok) return details;
    items.push({ text: text.text, assigneeId: details.assigneeId ?? null, dueDate: details.dueDate ?? null });
  }
  return { ok: true, items };
}

/**
 * The people a comment mentions, as sent: ids, each once, or why not. Nothing sent is no `ids` at all, which
 * leaves a comment's mentions as they are; an empty list mentions nobody.
 */
export function parseMentionIds(raw: unknown): { ok: true; ids?: string[] } | Refused {
  if (raw === undefined || raw === null) return { ok: true };
  const ids = idList(raw);
  if (!ids) return no("mentionIds must be a list of people.");
  if (ids.length > MAX_MENTIONS) return no(`A comment can mention at most ${MAX_MENTIONS} people.`);
  return { ok: true, ids };
}

/**
 * The comment a reply is kept under: the first comment of the thread it answers. Threads are one level deep,
 * so a reply to a reply goes under that reply's own parent.
 */
export function threadOf(comment: { id: string; parentId: string | null }): string {
  return comment.parentId ?? comment.id;
}

/**
 * One page of a card's threads: `newest` is the threads' first comments read newest first, one more than a
 * page when there are more. The page comes back oldest first, as the card shows them.
 */
export function threadPage<T>(newest: readonly T[], size = COMMENT_THREADS): { threads: T[]; more: boolean } {
  return { threads: newest.slice(0, size).reverse(), more: newest.length > size };
}

/** The time a page of threads ends before, as sent, or why not. */
export function parseBefore(raw: unknown): { ok: true; before: string } | Refused {
  const sent = typeof raw === "string" ? raw.trim() : "";
  if (!sent || Number.isNaN(Date.parse(sent))) return no("before must be the time of the oldest comment shown.");
  // As sent, to the microsecond the database keeps.
  return { ok: true, before: sent };
}

/** A comment, or why not. */
export function parseComment(raw: unknown): { ok: true; body: string } | Refused {
  const body = lines(raw);
  if (!body) return no("A comment needs some text.");
  if (body.length > MAX_BOARD_TEXT) return no(`A comment must be ${MAX_BOARD_TEXT.toLocaleString("en-GB")} characters or fewer.`);
  return { ok: true, body };
}

/**
 * A checklist's new order as sent: every item's id, each once and none missing, or why not. The list may
 * have changed under whoever is arranging it.
 */
export function parseCheckOrder(raw: unknown, current: readonly string[]): { ok: true; ids: string[] } | Refused {
  const ids = idList(raw);
  if (!ids) return no("ids must be a list of checklist items.");
  if (ids.length !== current.length || ids.some((item) => !current.includes(item))) {
    return no("The checklist has changed. Read the card again.");
  }
  return { ok: true, ids };
}

/**
 * What a search of cards looks for, as typed, or why not: the words anywhere in a title or a description
 * (as a pattern, with % and _ read as themselves), and a card's number when that is what was typed
 * ("142" or "#142").
 */
export function parseCardSearch(raw: unknown): { ok: true; pattern: string; number: number | null; code: string | null } | Refused {
  const q = line(raw);
  if (q.length < 2) return no("Type at least 2 characters to search.");
  if (q.length > 200) return no("That is too much to search for.");
  const digits = /^#?(\d{1,9})$/.exec(q);
  // A card's ID or a piece of it, in the characters an ID is made of: anywhere in it, or from its start when C- was typed.
  const id = /^(c-)?([2-9a-hjkmnp-z]{1,8})$/i.exec(q);
  const code = id ? (id[1] ? `C-${id[2].toUpperCase()}%` : `%${id[2].toUpperCase()}%`) : null;
  return { ok: true, pattern: `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, number: digits ? Number(digits[1]) : null, code };
}

/** The files a new card starts with, as sent: ids, each once, or why not. None sent is none. */
export function parseNewFileIds(raw: unknown): { ok: true; ids: string[] } | Refused {
  if (raw === undefined || raw === null) return { ok: true, ids: [] };
  const ids = idList(raw);
  if (!ids) return no("fileIds must be a list of files.");
  if (ids.length > MAX_CARD_FILES) return no(`A card can have at most ${MAX_CARD_FILES} files.`);
  return { ok: true, ids };
}

/** How many files, in words: "1 file", "3 files". Never their names: someone reading a card's history may not see them. */
export const filesText = (count: number) => `${count} ${count === 1 ? "file" : "files"}`;

/** The files to attach as sent: ids, each once, or why not. */
export function parseFileIds(raw: unknown): { ok: true; ids: string[] } | Refused {
  const ids = idList(raw);
  if (!ids || ids.length === 0) return no("documentIds must be a list of files.");
  if (ids.length > MAX_CARD_FILES) return no(`Attach ${MAX_CARD_FILES} files or fewer at once.`);
  return { ok: true, ids };
}
