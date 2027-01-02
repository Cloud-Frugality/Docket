// Boards: who may see and change one, and what a board, its columns and its labels may hold.
// No database here, so the tests run this file. Fields are in board-fields.ts, cards in board-cards.ts.
import { MAX_CATEGORY_FIELDS } from "./document-fields.ts";
import { isUuid } from "./validation.ts";

/** The tones a column or a label can have. The app gives each its own tint. */
export const BOARD_COLOURS = ["grey", "blue", "green", "yellow", "orange", "red", "purple", "teal"] as const;
export type BoardColour = (typeof BOARD_COLOURS)[number];

export const MAX_BOARD_NAME = 100;
export const MAX_COLUMN_NAME = 100;
export const MAX_LABEL_NAME = 50;
export const MAX_CARD_TITLE = 200;
/** A board's and a card's description, and a comment. */
export const MAX_BOARD_TEXT = 4000;
export const MAX_CHECK_TEXT = 200;
export const MAX_BOARDS_A_TEAM = 200;
export const MAX_TEMPLATES_A_TEAM = 50;
export const MAX_COLUMNS = 50;
export const MAX_LABELS = 50;
export const MAX_BOARD_FIELDS = MAX_CATEGORY_FIELDS;
/** The most cards a board holds, and so the most one read gives. */
export const MAX_BOARD_CARDS = 2000;
/** The most cards My Cards lists. */
export const MAX_MY_CARDS = 500;
export const MAX_COLUMN_LIMIT = 999;
/** The longest a column's minimum or maximum time can be: a year of hours. */
export const MAX_COLUMN_HOURS = 8760;
export const MAX_ASSIGNEES = 20;
export const MAX_CHECK_ITEMS = 50;
/** Replies included. It was 500 once: a card from then keeps what it has and takes no more. */
export const MAX_COMMENTS = 150;
/** The most new things, and the most cards coming due, the news read gives. */
export const MAX_CARD_NEWS = 50;
export const MAX_CARD_FILES = 50;
/** The most people one comment mentions. */
export const MAX_MENTIONS = 20;
export const MAX_ACCESS_ENTRIES = 200;
/** The most archived cards one read lists, and the most a search finds. */
export const MAX_ARCHIVED_CARDS = 500;
export const MAX_FOUND_CARDS = 50;
/** How many threads of comments a card read gives at a time. */
export const COMMENT_THREADS = 30;
export const MAX_ARCHIVE_DAYS = 365;

export const BOARDS_OFF = "Boards are switched off for this organisation.";
export const MANAGERS_DELETE_CARDS = "Only this board's managers can delete a card. Archive it instead.";
export const VIEW_ONLY_BOARD = "You can view this board but not change it.";
export const COMMENT_ONLY_BOARD = "You can comment on this board but not change its cards.";
export const MANAGERS_ONLY = "Only the team's admins or a global admin can do that.";
export const ARCHIVED_BOARD = "Restore this board first.";
export const ARCHIVED_CARD = "Restore this card first.";
export const STALE_CARD = "Someone changed this card. Read it again.";

export type Raw = Record<string, unknown>;
export type Refused = { ok: false; error: string };
export const no = (error: string): Refused => ({ ok: false, error });
export const asRow = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {});
/** One line: trimmed, with runs of spaces closed up. */
export const line = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
/** Several lines as typed: the line breaks kept, the ends trimmed. */
export const lines = (value: unknown) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "");
export const id = (value: unknown) => (isUuid(value) ? value.trim().toLowerCase() : null);

// ---------------------------------------------------------------- who may do what

/** How far someone gets with a board: nothing, reading it, commenting on its cards, changing them, or setting it up. */
export type BoardLevel = "none" | "view" | "comment" | "edit" | "manage";

const RANK: Record<BoardLevel, number> = { none: 0, view: 1, comment: 2, edit: 3, manage: 4 };
/** Whether a level is at least the one an action needs. */
export const reaches = (level: BoardLevel, need: BoardLevel) => RANK[level] >= RANK[need];

/** Why a level is not enough for what is being done. */
export function levelRefusal(level: BoardLevel, need: BoardLevel): string {
  if (need === "manage") return MANAGERS_ONLY;
  return level === "comment" ? COMMENT_ONLY_BOARD : VIEW_ONLY_BOARD;
}

export const ACCESS_KINDS = ["person", "team", "group"] as const;
export type AccessKind = (typeof ACCESS_KINDS)[number];

/** One line of a board's list: a person, a team or a group, to view, to comment or to edit. Can edit is Can comment too. */
export interface AccessEntry {
  kind: AccessKind;
  id: string;
  canEdit: boolean;
  canComment: boolean;
}

export interface BoardCaller {
  callerId: string;
  globalAdmin: boolean;
  teamIds: readonly string[];
  adminTeamIds: readonly string[];
  /** The groups (approver groups) they are in. */
  groupIds: readonly string[];
}

/** Whether an entry names the caller: themselves, a team they are in or a group they are in. */
export function entryReaches(entry: AccessEntry, caller: BoardCaller): boolean {
  if (entry.kind === "person") return entry.id === caller.callerId;
  return (entry.kind === "team" ? caller.teamIds : caller.groupIds).includes(entry.id);
}

/**
 * The caller's level on a board. Global admins and the admins of its team manage every board of the team.
 * Anyone else gets the most its list gives them, by name or through a team or group; being in the board's
 * team gives nothing by itself.
 */
export function boardLevel(caller: BoardCaller, teamId: string, entries: readonly AccessEntry[]): BoardLevel {
  if (caller.globalAdmin || caller.adminTeamIds.includes(teamId)) return "manage";
  const mine = entries.filter((entry) => entryReaches(entry, caller));
  if (mine.length === 0) return "none";
  if (mine.some((entry) => entry.canEdit)) return "edit";
  return mine.some((entry) => entry.canComment) ? "comment" : "view";
}

/**
 * Whether a board's client or engagement is one the caller sees, given the ones they do (by the rule the
 * Documents page uses). A board tied to neither is nobody's to hide; one tied to an engagement goes by the
 * engagement, which can be seen without the rest of its client.
 */
export function homeSeen(
  board: { clientId: string | null; engagementId: string | null },
  seenClients: ReadonlySet<string>,
  seenEngagements: ReadonlySet<string>,
): boolean {
  if (board.engagementId) return seenEngagements.has(board.engagementId);
  return !board.clientId || seenClients.has(board.clientId);
}

/** Who may see a board, as sent: one line each, and the same one twice keeps Can edit and Can comment if either says so. */
export function parseAccessEntries(raw: unknown): { ok: true; entries: AccessEntry[] } | Refused {
  if (raw === undefined || raw === null) return { ok: true, entries: [] };
  if (!Array.isArray(raw)) return no("entries must be a list.");
  const entries: AccessEntry[] = [];
  for (const item of raw) {
    const row = asRow(item);
    const entryId = id(row.id);
    if (!(ACCESS_KINDS as readonly unknown[]).includes(row.kind) || !entryId) return no("Everyone added needs a kind (person, team or group) and a valid id.");
    const same = entries.find((entry) => entry.kind === row.kind && entry.id === entryId);
    const canEdit = row.canEdit === true;
    const canComment = canEdit || row.canComment === true;
    if (same) {
      same.canEdit = same.canEdit || canEdit;
      same.canComment = same.canComment || canComment;
    } else entries.push({ kind: row.kind as AccessKind, id: entryId, canEdit, canComment });
  }
  if (entries.length > MAX_ACCESS_ENTRIES) return no("That is too many people, teams and groups.");
  return { ok: true, entries };
}

/** Editing a comment: only your own, and only while you may comment on the board's cards. */
export function mayEditComment(level: BoardLevel, author: string | null, callerId: string): boolean {
  return reaches(level, "comment") && author === callerId;
}

/** Deleting a comment: your own while you may comment on the board's cards, or anyone's if you manage the board. */
export function mayDeleteComment(level: BoardLevel, author: string | null, callerId: string): boolean {
  return level === "manage" || (reaches(level, "comment") && author === callerId);
}

// ---------------------------------------------------------------- a board's own details

/**
 * A board's name and description as sent. Creating, the name is required; changing, only what is sent comes back.
 */
export function parseBoardDetails(payload: Raw, creating: boolean): { ok: true; name?: string; description?: string } | Refused {
  const details: { ok: true; name?: string; description?: string } = { ok: true };
  if (creating || payload.name !== undefined) {
    const name = line(payload.name);
    if (!name) return no("A board needs a name.");
    if (name.length > MAX_BOARD_NAME) return no(`A board's name must be ${MAX_BOARD_NAME} characters or fewer.`);
    details.name = name;
  }
  if (creating || payload.description !== undefined) {
    const description = lines(payload.description);
    if (description.length > MAX_BOARD_TEXT) return no(`Description must be ${MAX_BOARD_TEXT.toLocaleString("en-GB")} characters or fewer.`);
    details.description = description;
  }
  return details;
}

/**
 * After how many days in the Done column a card is archived by itself, as sent: null (or nothing typed) is
 * never, or why not.
 */
export function parseArchiveDays(raw: unknown): { ok: true; days: number | null } | Refused {
  if (raw === null || raw === "") return { ok: true, days: null };
  const days = typeof raw === "number" || typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isInteger(days) || days < 1 || days > MAX_ARCHIVE_DAYS) return no(`archiveDoneDays must be a whole number from 1 to ${MAX_ARCHIVE_DAYS}, or empty.`);
  return { ok: true, days };
}

/** A template's name, or why not. */
export function parseTemplateName(raw: unknown): { ok: true; name: string } | Refused {
  const name = line(raw);
  if (!name) return no("A template needs a name.");
  if (name.length > MAX_BOARD_NAME) return no(`A template's name must be ${MAX_BOARD_NAME} characters or fewer.`);
  return { ok: true, name };
}

// ---------------------------------------------------------------- columns and labels

export interface BoardColumn {
  id: string;
  name: string;
  colour: BoardColour;
  /** Cards here are finished. At most one column of a board. */
  done: boolean;
  /** The most cards it should hold; null for none. The app shows it, and it is only enforced while limitHolds. */
  limit: number | null;
  /** The limit is a rule: a card can't be added or moved in once the column holds that many. */
  limitHolds: boolean;
  /** The least and the most hours a card should stay here, which the app marks and nothing enforces; null for none. */
  minHours: number | null;
  maxHours: number | null;
}

export interface BoardLabel {
  id: string;
  name: string;
  colour: BoardColour;
}

/** What a new board has when nothing else is asked for. */
export const DEFAULT_COLUMNS: readonly Omit<BoardColumn, "id">[] = [
  { name: "To Do", colour: "grey", done: false, limit: null, limitHolds: false, minHours: null, maxHours: null },
  { name: "In Progress", colour: "blue", done: false, limit: null, limitHolds: false, minHours: null, maxHours: null },
  { name: "Done", colour: "green", done: true, limit: null, limitHolds: false, minHours: null, maxHours: null },
];

/** The labels a new board starts with, to mark how much a card matters. A template or a copy brings its own. */
export const DEFAULT_LABELS: readonly Omit<BoardLabel, "id">[] = [
  { name: "Critical", colour: "red" },
  { name: "High", colour: "orange" },
  { name: "Medium", colour: "yellow" },
  { name: "Low", colour: "green" },
];

/** A colour as sent: grey when none is, null when it is not one of ours. */
function colourOf(raw: unknown): BoardColour | null {
  if (raw === undefined || raw === null || raw === "") return "grey";
  return (BOARD_COLOURS as readonly unknown[]).includes(raw) ? raw as BoardColour : null;
}

/** The id a column or label is saved under: its own when the board has it, a new one when none is sent. */
function rowId(raw: unknown, existing: readonly string[], taken: readonly string[], newId: () => string): string | null {
  if (raw === undefined || raw === null || raw === "") return newId();
  const sent = id(raw);
  return sent && existing.includes(sent) && !taken.includes(sent) ? sent : null;
}

/** A time in hours as sent: null for none, undefined when it is not a whole number in range. */
function hoursOf(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  const hours = typeof raw === "number" || typeof raw === "string" ? Number(raw) : NaN;
  return Number.isInteger(hours) && hours >= 1 && hours <= MAX_COLUMN_HOURS ? hours : undefined;
}

/**
 * The least and the most hours a card should stay in a column, as sent, or why not. Either may be empty.
 * `of` names the column in the message when several are being saved.
 */
export function parseColumnTimes(minRaw: unknown, maxRaw: unknown, of = ""): { ok: true; minHours: number | null; maxHours: number | null } | Refused {
  const minHours = hoursOf(minRaw);
  const maxHours = hoursOf(maxRaw);
  if (minHours === undefined) return no(`The minimum time${of} must be a whole number of hours from 1 to ${MAX_COLUMN_HOURS}, or empty.`);
  if (maxHours === undefined) return no(`The maximum time${of} must be a whole number of hours from 1 to ${MAX_COLUMN_HOURS}, or empty.`);
  if (minHours !== null && maxHours !== null && maxHours < minHours) return no(`The maximum time${of} can't be shorter than the minimum.`);
  return { ok: true, minHours, maxHours };
}

/**
 * A board's columns as sent, whole and in order, or why they can't be saved. `existing` is the ids the board
 * has now: a column without an id is new and is given one, and `removed` is the ones left out. `before` is
 * the columns as they stand: one that stays keeps its times, its colour and whether its limit holds unless
 * they are sent. A colour is not asked for: a new column without one is grey.
 */
export function parseColumns(
  raw: unknown,
  existing: readonly string[],
  newId: () => string,
  before: readonly (Pick<BoardColumn, "id" | "minHours" | "maxHours"> & Partial<Pick<BoardColumn, "colour" | "limitHolds">>)[] = [],
): { ok: true; columns: BoardColumn[]; removed: string[] } | Refused {
  if (!Array.isArray(raw) || raw.length === 0) return no("A board needs at least one stage.");
  if (raw.length > MAX_COLUMNS) return no(`A board can have at most ${MAX_COLUMNS} stages.`);
  const columns: BoardColumn[] = [];
  for (const item of raw) {
    const row = asRow(item);
    const name = line(row.name);
    if (!name) return no("Give every stage a name.");
    if (name.length > MAX_COLUMN_NAME) return no(`A stage's name must be ${MAX_COLUMN_NAME} characters or fewer.`);
    if (columns.some((c) => c.name.toLowerCase() === name.toLowerCase())) return no(`Two stages are named "${name}".`);
    let limit: number | null = null;
    if (row.limit !== undefined && row.limit !== null && row.limit !== "") {
      limit = Number(row.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COLUMN_LIMIT) return no(`The card limit of "${name}" is a whole number from 1 to ${MAX_COLUMN_LIMIT}.`);
    }
    const columnId = rowId(row.id, existing, columns.map((c) => c.id), newId);
    if (!columnId) return no("A stage sent is not one of this board's. Read the board again.");
    const was = before.find((c) => c.id === columnId);
    const colour = row.colour === undefined || row.colour === null || row.colour === "" ? (was?.colour ?? "grey") : colourOf(row.colour);
    if (!colour) return no(`"${name}" has a colour that isn't known. It is one of: ${BOARD_COLOURS.join(", ")}.`);
    if (row.limitHolds !== undefined && row.limitHolds !== null && typeof row.limitHolds !== "boolean") return no(`limitHolds of "${name}" must be true or false.`);
    const limitHolds = typeof row.limitHolds === "boolean" ? row.limitHolds : (was?.limitHolds ?? false);
    const times = parseColumnTimes(
      row.minHours === undefined ? was?.minHours : row.minHours,
      row.maxHours === undefined ? was?.maxHours : row.maxHours,
      ` of "${name}"`,
    );
    if (!times.ok) return times;
    columns.push({ id: columnId, name, colour, done: row.done === true, limit, limitHolds, minHours: times.minHours, maxHours: times.maxHours });
  }
  if (columns.filter((c) => c.done).length > 1) return no("Only one stage can be the Done stage.");
  return { ok: true, columns, removed: existing.filter((columnId) => !columns.some((c) => c.id === columnId)) };
}

/**
 * Where the cards of the removed columns go: `{ removed id: kept id }`, or why the save is refused. A removed
 * column with no cards needs nothing; one with cards must name a column the board had before and still has.
 */
export function columnMoves(
  removed: readonly { id: string; name: string; cards: number }[],
  kept: readonly string[],
  raw: unknown,
): { ok: true; moves: Record<string, string> } | Refused {
  const sent = asRow(raw);
  const moves: Record<string, string> = {};
  for (const column of removed) {
    if (column.cards === 0) continue;
    const target = id(sent[column.id]);
    if (!target || !kept.includes(target)) {
      const cards = column.cards === 1 ? "1 card" : `${column.cards} cards`;
      return no(`"${column.name}" has ${cards}. Choose the stage they move to before it is removed.`);
    }
    moves[column.id] = target;
  }
  return { ok: true, moves };
}

/** What someone is told when a column whose limit holds is full. */
export const columnFullText = (name: string, limit: number) => `"${name}" holds at most ${limit} ${limit === 1 ? "card" : "cards"}.`;

/** A board's labels as sent, whole and in order, or why they can't be saved. One without an id is new. */
export function parseLabels(
  raw: unknown,
  existing: readonly string[],
  newId: () => string,
): { ok: true; labels: BoardLabel[] } | Refused {
  if (raw === undefined || raw === null) return { ok: true, labels: [] };
  if (!Array.isArray(raw)) return no("labels must be a list.");
  if (raw.length > MAX_LABELS) return no(`A board can have at most ${MAX_LABELS} labels.`);
  const labels: BoardLabel[] = [];
  for (const item of raw) {
    const row = asRow(item);
    const name = line(row.name);
    if (!name) return no("Give every label a name.");
    if (name.length > MAX_LABEL_NAME) return no(`A label's name must be ${MAX_LABEL_NAME} characters or fewer.`);
    if (labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) return no(`Two labels are named "${name}".`);
    const colour = colourOf(row.colour);
    if (!colour) return no(`"${name}" has a colour that isn't known. It is one of: ${BOARD_COLOURS.join(", ")}.`);
    const labelId = rowId(row.id, existing, labels.map((l) => l.id), newId);
    if (!labelId) return no("A label sent is not one of this board's. Read the board again.");
    labels.push({ id: labelId, name, colour });
  }
  return { ok: true, labels };
}
