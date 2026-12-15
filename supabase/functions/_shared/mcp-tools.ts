// The tools Docket offers an assistant, what each takes, and the checks on what it is sent. Each tool belongs to
// one of the abilities the organisation ticks (assistants.ts), and is offered only while assistants are on and
// that ability is ticked. Every tool runs as the person, through the app's own handlers. None deletes, archives,
// approves, or changes access, settings or people. Free of the database, so the tests run this file.
import { isIsoDateString, isUuid } from "./validation.ts";
import { CARD_PRIORITIES, CARD_STATUSES, MAX_ASSIGNEES, MAX_BOARD_NAME, MAX_BOARD_TEXT, MAX_CARD_TITLE } from "./boards.ts";
import { MAX_FOLDER_NAME } from "./document-folders.ts";
import type { AssistantAbility, AssistantSetting } from "./assistants.ts";
import type { ToolDefinition } from "./mcp-protocol.ts";

interface Field {
  kind: "id" | "text" | "count" | "choice" | "list";
  about: string;
  required?: boolean;
  /** Longest text (each item's, for a list), or the largest count. */
  max?: number;
  min?: number;
  /** A choice's values. */
  values?: readonly string[];
  /** The most items in a list. */
  items?: number;
}

interface Tool {
  name: string;
  /** What a person sees for it, in Title Case. */
  title: string;
  description: string;
  ability: AssistantAbility;
  changes: boolean;
  fields: Record<string, Field>;
}

export const MAX_SEARCH_WORDS = 200;
export const MAX_FILES_FOUND = 50;
/** The most of a file's text one read gives. */
export const MAX_FILE_TEXT = 100_000;
/** The largest file an assistant may upload, once decoded. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** Base64 of the largest file, with room for line breaks. */
const MAX_BASE64 = Math.ceil(MAX_UPLOAD_BYTES / 3) * 4 + 200_000;
const MAX_NAME = 200;
const MAX_FILE_NAME = 255;
const MAX_PERSON = 320;

const TOOLS: readonly Tool[] = [
  // ------------------------------------------------------------ files.find
  {
    name: "search_files",
    title: "Search Files",
    description: "Searches the files the person can see by words in their name, details or ID, optionally within one client, engagement or folder. Gives each file's id, name, place, category, status, approval and version.",
    ability: "files.find",
    changes: false,
    fields: {
      words: { kind: "text", about: "What to look for.", max: MAX_SEARCH_WORDS },
      clientId: { kind: "id", about: "Only files of this client." },
      engagementId: { kind: "id", about: "Only files of this engagement." },
      folderId: { kind: "id", about: "Only files in this folder and the folders under it." },
      limit: { kind: "count", about: `How many to give, at most ${MAX_FILES_FOUND}.`, min: 1, max: MAX_FILES_FOUND },
    },
  },
  {
    name: "get_file",
    title: "Get File",
    description: "Gives one file's details: where it is, its category, status, approval, hold, extra fields, every version with who added it and when, and a docket:// link that opens it in Docket.",
    ability: "files.find",
    changes: false,
    fields: { fileId: { kind: "id", about: "The file's id, as search_files gives it.", required: true } },
  },
  // ------------------------------------------------------------ files.read
  {
    name: "read_file",
    title: "Read File",
    description: `Gives the text of a file: plain text, Word, Excel, PowerPoint, OpenDocument, PDF and email. Its latest version unless a version is asked for. At most ${MAX_FILE_TEXT.toLocaleString("en-GB")} characters.`,
    ability: "files.read",
    changes: false,
    fields: {
      fileId: { kind: "id", about: "The file's id.", required: true },
      version: { kind: "count", about: "Which version, from 1. Leave out for the latest.", min: 1, max: 100_000 },
    },
  },
  // ------------------------------------------------------------ files.upload
  {
    name: "upload_file",
    title: "Upload File",
    description: `Adds a file as the person: a new file in a client, engagement or folder with a name and a category, or, with fileId, a new version of an existing file, which keeps its name, place and details. The content is given as text (saved as UTF-8) or as base64, at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. A new file is filed as Final. The organisation's file types, size limit and checks apply, and a file someone else has checked out can't take a new version.`,
    ability: "files.upload",
    changes: true,
    fields: {
      fileId: { kind: "id", about: "For a new version: the file it is a version of." },
      clientId: { kind: "id", about: "For a new file: the client whose own files it goes in." },
      engagementId: { kind: "id", about: "For a new file: the engagement it goes in." },
      folderId: { kind: "id", about: "For a new file: the folder it goes in." },
      name: { kind: "text", about: "For a new file: its name, with the ending that says its type (for example notes.txt).", max: MAX_FILE_NAME },
      category: { kind: "text", about: "For a new file: the name of its document category.", max: MAX_NAME },
      text: { kind: "text", about: "The content as text. Give text or base64.", max: MAX_UPLOAD_BYTES },
      base64: { kind: "text", about: "The content as base64. Give text or base64.", max: MAX_BASE64 },
    },
  },
  // ------------------------------------------------------------ files.organise
  {
    name: "rename_file",
    title: "Rename File",
    description: "Gives a file a new name, as the person. The ending stays, so the file keeps its type; older versions keep the names they had.",
    ability: "files.organise",
    changes: true,
    fields: {
      fileId: { kind: "id", about: "The file's id.", required: true },
      name: { kind: "text", about: "The new name, with the same ending.", required: true, max: MAX_FILE_NAME },
    },
  },
  {
    name: "move_file",
    title: "Move File",
    description: "Moves a file, with every version, to a client's own files, an engagement or a folder, as the person. Moved to another client or engagement, its approval starts again there.",
    ability: "files.organise",
    changes: true,
    fields: {
      fileId: { kind: "id", about: "The file's id.", required: true },
      clientId: { kind: "id", about: "Move it to this client's own files, outside any folder." },
      engagementId: { kind: "id", about: "Move it to this engagement, outside any folder." },
      folderId: { kind: "id", about: "Move it into this folder." },
    },
  },
  // ------------------------------------------------------------ places.see
  {
    name: "list_clients",
    title: "List Clients",
    description: "Lists the clients the person can see, with each one's team, optionally only those whose name holds some words.",
    ability: "places.see",
    changes: false,
    fields: { words: { kind: "text", about: "Part of the name.", max: MAX_SEARCH_WORDS } },
  },
  {
    name: "list_engagements",
    title: "List Engagements",
    description: "Lists the engagements of one client that the person can see.",
    ability: "places.see",
    changes: false,
    fields: { clientId: { kind: "id", about: "The client.", required: true } },
  },
  {
    name: "list_folders",
    title: "List Folders",
    description: "Lists the folders of one client's own files, or of one engagement, with how many files each holds. Give clientId or engagementId.",
    ability: "places.see",
    changes: false,
    fields: {
      clientId: { kind: "id", about: "The client whose own folders to list." },
      engagementId: { kind: "id", about: "The engagement whose folders to list." },
    },
  },
  // ------------------------------------------------------------ places.folders
  {
    name: "create_folder",
    title: "Create Folder",
    description: "Adds a folder, as the person, to a client's own files or an engagement, or inside another folder. Refused when the organisation has folders switched off.",
    ability: "places.folders",
    changes: true,
    fields: {
      name: { kind: "text", about: "The folder's name.", required: true, max: MAX_FOLDER_NAME },
      clientId: { kind: "id", about: "Add it to this client's own files." },
      engagementId: { kind: "id", about: "Add it to this engagement." },
      parentFolderId: { kind: "id", about: "Add it inside this folder." },
    },
  },
  // ------------------------------------------------------------ places.records
  {
    name: "create_client",
    title: "Create Client",
    description: "Adds a client, as the person, to one of their teams. Refused when the client form has required fields beyond the name.",
    ability: "places.records",
    changes: true,
    fields: {
      name: { kind: "text", about: "The client's name.", required: true, max: MAX_NAME },
      teamId: { kind: "id", about: "The team it belongs to. May be left out when the person is in one team only." },
    },
  },
  {
    name: "create_engagement",
    title: "Create Engagement",
    description: "Adds an engagement to a client, as the person. It belongs to the client's team. Refused when the engagement form has required fields beyond the name, client and type.",
    ability: "places.records",
    changes: true,
    fields: {
      clientId: { kind: "id", about: "The client it is for.", required: true },
      name: { kind: "text", about: "The engagement's name.", required: true, max: MAX_NAME },
      type: { kind: "text", about: "The name of its engagement type.", required: true, max: MAX_NAME },
    },
  },
  // ------------------------------------------------------------ boards.see
  {
    name: "list_boards",
    title: "List Boards",
    description: "Lists the boards the person can see, with each board's id, team and how many cards it holds.",
    ability: "boards.see",
    changes: false,
    fields: { teamId: { kind: "id", about: "Only this team's boards." } },
  },
  {
    name: "search_cards",
    title: "Search Cards",
    description: "Searches the cards on the boards the person can see by words in their title or description, or by number or ID.",
    ability: "boards.see",
    changes: false,
    fields: {
      words: { kind: "text", about: "What to look for, at least 2 characters.", required: true, max: MAX_SEARCH_WORDS },
      teamId: { kind: "id", about: "Only this team's boards." },
    },
  },
  {
    name: "get_card",
    title: "Get Card",
    description: "Gives one card whole: its title, board, stage, the board's stages, people, due date, labels, status, priority, checklist, description, latest comments and its revision.",
    ability: "boards.see",
    changes: false,
    fields: { cardId: { kind: "id", about: "The card's id.", required: true } },
  },
  {
    name: "my_cards",
    title: "My Cards",
    description: "Lists the cards the person is on that are not done, soonest due first.",
    ability: "boards.see",
    changes: false,
    fields: { teamId: { kind: "id", about: "Only this team's boards." } },
  },
  // ------------------------------------------------------------ boards.comment
  {
    name: "add_card_comment",
    title: "Add Card Comment",
    description: "Adds a comment to a card, as the person.",
    ability: "boards.comment",
    changes: true,
    fields: {
      cardId: { kind: "id", about: "The card's id.", required: true },
      text: { kind: "text", about: "The comment.", required: true, max: MAX_BOARD_TEXT },
    },
  },
  // ------------------------------------------------------------ boards.cards
  {
    name: "create_card",
    title: "Create Card",
    description: "Adds a card to a board, as the person. It goes in the named stage, or the board's first.",
    ability: "boards.cards",
    changes: true,
    fields: {
      boardId: { kind: "id", about: "The board's id.", required: true },
      title: { kind: "text", about: "The card's title.", required: true, max: MAX_CARD_TITLE },
      stage: { kind: "text", about: "The name of the stage (column) to put it in.", max: 200 },
      description: { kind: "text", about: "What the card is about.", max: MAX_BOARD_TEXT },
    },
  },
  {
    name: "update_card",
    title: "Update Card",
    description: "Changes a card, as the person: its title, description, stage, priority, status or due date, and who is on it. Only what is given changes. It needs the revision get_card gave: if the card has changed since, the update is refused and the card must be read again.",
    ability: "boards.cards",
    changes: true,
    fields: {
      cardId: { kind: "id", about: "The card's id.", required: true },
      revision: { kind: "count", about: "The card's revision, as get_card gave it.", required: true, min: 0, max: 1_000_000_000 },
      title: { kind: "text", about: "A new title.", max: MAX_CARD_TITLE },
      description: { kind: "text", about: "A new description, in place of the old one.", max: MAX_BOARD_TEXT },
      stage: { kind: "text", about: "The name of the stage (column) to move it to.", max: 200 },
      priority: { kind: "choice", about: "Its priority.", values: CARD_PRIORITIES },
      status: { kind: "choice", about: "Its status.", values: CARD_STATUSES },
      dueDate: { kind: "text", about: 'Its due date as YYYY-MM-DD, or "none" to clear it.', max: 10 },
      assign: { kind: "list", about: "People to put on it, by email or name, from those who can see the board.", items: MAX_ASSIGNEES, max: MAX_PERSON },
      unassign: { kind: "list", about: "People to take off it, by email or name.", items: MAX_ASSIGNEES, max: MAX_PERSON },
    },
  },
  // ------------------------------------------------------------ boards.create
  {
    name: "create_board",
    title: "Create Board",
    description: "Adds a board, as the person, who must be an admin of its team. It starts with the stages To Do, In Progress and Done, and only the team's admins see it until they add people. It may belong to a client or an engagement of the team.",
    ability: "boards.create",
    changes: true,
    fields: {
      name: { kind: "text", about: "The board's name.", required: true, max: MAX_BOARD_NAME },
      teamId: { kind: "id", about: "Its team. May be left out when a client or engagement is given, or the person is in one team only." },
      clientId: { kind: "id", about: "The client it belongs to." },
      engagementId: { kind: "id", about: "The engagement it belongs to." },
    },
  },
];

function schemaOf(tool: Tool): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(tool.fields)) {
    properties[name] = field.kind === "id"
      ? { type: "string", format: "uuid", description: field.about }
      : field.kind === "count"
      ? { type: "integer", minimum: field.min, maximum: field.max, description: field.about }
      : field.kind === "choice"
      ? { type: "string", enum: field.values, description: field.about }
      : field.kind === "list"
      ? { type: "array", items: { type: "string", maxLength: field.max }, maxItems: field.items, description: field.about }
      : { type: "string", maxLength: field.max, description: field.about };
  }
  const required = Object.entries(tool.fields).filter(([, f]) => f.required).map(([name]) => name);
  return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

/**
 * What a client is told about a tool before it calls it. Anthropic's directory asks for destructiveHint on
 * anything that changes data, and it makes Claude ask the person first. Adding twice adds two, so the changing
 * tools are not idempotent. Every tool stays inside Docket, never the wider web.
 */
export function annotationsOf(tool: { title: string; changes: boolean }): Record<string, unknown> {
  return { title: tool.title, readOnlyHint: !tool.changes, destructiveHint: tool.changes, idempotentHint: !tool.changes, openWorldHint: false };
}

/** The tools offered: none while assistants are off, else those of the abilities ticked. */
export function toolsFor(assistants: AssistantSetting, abilities: readonly AssistantAbility[]): ToolDefinition[] {
  if (assistants !== "on") return [];
  return TOOLS.filter((tool) => abilities.includes(tool.ability)).map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: schemaOf(tool),
    annotations: annotationsOf(tool),
  }));
}

export const TOOL_NAMES = TOOLS.map((tool) => tool.name);

/** The ability a tool belongs to. */
export const abilityOf = (name: string): AssistantAbility | null => TOOLS.find((tool) => tool.name === name)?.ability ?? null;

/** Whether a tool changes something. */
export const changesSomething = (name: string) => TOOLS.some((tool) => tool.name === name && tool.changes);

export type ToolArgs = Record<string, string | number | string[] | undefined>;

const given = (...values: unknown[]) => values.filter((v) => v !== undefined).length;

/** The checks that need more than one argument; null when they pass. */
function together(name: string, out: ToolArgs): string | null {
  switch (name) {
    case "search_files":
      return !out.words && !out.clientId && !out.engagementId && !out.folderId ? "Give some words, or a client, engagement or folder to look in." : null;
    case "list_folders":
      return given(out.clientId, out.engagementId) !== 1 ? "Give either clientId or engagementId." : null;
    case "create_folder":
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      return !out.clientId && !out.engagementId && !out.parentFolderId ? "Say where the folder goes: clientId, engagementId or parentFolderId." : null;
    case "move_file":
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      return !out.clientId && !out.engagementId && !out.folderId ? "Say where the file goes: clientId, engagementId or folderId." : null;
    case "upload_file": {
      if (given(out.text, out.base64) !== 1) return "Give the content as text or as base64, one of them.";
      if (out.fileId) {
        return given(out.clientId, out.engagementId, out.folderId, out.name, out.category) > 0
          ? "A new version keeps its file's name, place and details: give only fileId and the content."
          : null;
      }
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      if (!out.clientId && !out.engagementId && !out.folderId) return "Say where the new file goes: clientId, engagementId or folderId. For a new version, give fileId.";
      if (!out.name) return "A new file needs a name.";
      if (!out.category) return "A new file needs a category.";
      return null;
    }
    case "update_card": {
      if (given(out.title, out.description, out.stage, out.priority, out.status, out.dueDate, out.assign, out.unassign) === 0) {
        return "Give at least one thing to change.";
      }
      if (out.dueDate !== undefined && out.dueDate !== "none" && !isIsoDateString(out.dueDate)) return 'dueDate must be a date as YYYY-MM-DD, or "none".';
      const off = ((out.unassign ?? []) as string[]).map((p) => p.toLowerCase());
      const both = ((out.assign ?? []) as string[]).find((p) => off.includes(p.toLowerCase()));
      return both ? `"${both}" can't be both assigned and unassigned.` : null;
    }
    default:
      return null;
  }
}

/** What a tool was sent, checked against what it takes: the values, or why not. Words are trimmed; an empty one is left out. */
export function parseToolArgs(name: string, args: Record<string, unknown>): { ok: true; args: ToolArgs } | { ok: false; error: string } {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { ok: false, error: `Unknown tool: ${name}` };
  const out: ToolArgs = {};
  for (const [key, field] of Object.entries(tool.fields)) {
    const raw = args[key];
    const missing = raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "") || (Array.isArray(raw) && raw.length === 0);
    if (missing) {
      if (field.required) return { ok: false, error: `${key} is required.` };
      continue;
    }
    if (field.kind === "id") {
      if (!isUuid(raw)) return { ok: false, error: `${key} must be an id Docket gave.` };
      out[key] = (raw as string).trim().toLowerCase();
    } else if (field.kind === "count") {
      const n = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
      if (typeof n !== "number" || !Number.isInteger(n) || n < (field.min ?? 0) || n > (field.max ?? Number.MAX_SAFE_INTEGER)) {
        return { ok: false, error: `${key} must be a whole number from ${field.min ?? 0} to ${field.max}.` };
      }
      out[key] = n;
    } else if (field.kind === "choice") {
      const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (!(field.values ?? []).includes(value)) return { ok: false, error: `${key} must be one of: ${(field.values ?? []).join(", ")}.` };
      out[key] = value;
    } else if (field.kind === "list") {
      if (!Array.isArray(raw)) return { ok: false, error: `${key} must be a list.` };
      if (raw.length > (field.items ?? 0)) return { ok: false, error: `${key} can hold at most ${field.items} entries.` };
      const items: string[] = [];
      for (const item of raw) {
        if (typeof item !== "string" || !item.trim()) return { ok: false, error: `Each entry of ${key} must be some text.` };
        if (field.max && item.trim().length > field.max) return { ok: false, error: `Each entry of ${key} must be ${field.max} characters or fewer.` };
        if (!items.some((i) => i.toLowerCase() === item.trim().toLowerCase())) items.push(item.trim());
      }
      out[key] = items;
    } else {
      if (typeof raw !== "string") return { ok: false, error: `${key} must be text.` };
      // A file's content is kept as it is; everything else is trimmed.
      const text = key === "text" && name === "upload_file" ? raw : raw.trim();
      if (field.max && text.length > field.max) return { ok: false, error: `${key} must be ${field.max.toLocaleString("en-GB")} characters or fewer.` };
      out[key] = text;
    }
  }
  const refused = together(name, out);
  return refused ? { ok: false, error: refused } : { ok: true, args: out };
}

/** The bytes of an upload, from its text (as UTF-8) or its base64; or why not. */
export function uploadBytes(args: { text?: unknown; base64?: unknown }, max = MAX_UPLOAD_BYTES): { ok: true; bytes: Uint8Array } | { ok: false; error: string } {
  let bytes: Uint8Array;
  if (typeof args.text === "string") {
    bytes = new TextEncoder().encode(args.text);
  } else {
    const clean = typeof args.base64 === "string" ? args.base64.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/") : "";
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.replace(/=+$/, "").length % 4 === 1) return { ok: false, error: "base64 is not valid base64." };
    try {
      const binary = atob(clean);
      bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch {
      return { ok: false, error: "base64 is not valid base64." };
    }
  }
  if (bytes.length === 0) return { ok: false, error: "The file is empty. Give some content." };
  if (bytes.length > max) {
    return { ok: false, error: `The file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB; an assistant can upload at most ${max / 1024 / 1024} MB.` };
  }
  return { ok: true, bytes };
}

/** The one of a list whose name is this, ignoring case and spaces at the ends; or why not, naming the choices. */
export function pickByName<T extends { name: string }>(items: readonly T[], name: string, what: string): { ok: true; item: T } | { ok: false; error: string } {
  const wanted = name.trim().toLowerCase();
  const found = items.filter((item) => item.name.trim().toLowerCase() === wanted);
  if (found.length === 1) return { ok: true, item: found[0] };
  if (found.length > 1) return { ok: false, error: `More than one ${what} is called "${name}".` };
  if (items.length === 0) return { ok: false, error: `There is no ${what} to choose from here.` };
  const choices = items.slice(0, 40).map((item) => `"${item.name}"`).join(", ") + (items.length > 40 ? " and more" : "");
  return { ok: false, error: `"${name}" is not a ${what} here. Choose from: ${choices}.` };
}

export interface Person {
  id: string;
  name: string;
  email: string;
}

/**
 * The people named, by email or by name, among those given (`among` says who they are, for the message): each
 * must be exactly one of them. Their ids, or why not, naming who could not be found or was matched twice.
 */
export function matchPeople(people: readonly Person[], asked: readonly string[], among: string): { ok: true; ids: string[] } | { ok: false; error: string } {
  const ids: string[] = [];
  for (const who of asked) {
    const wanted = who.trim().toLowerCase();
    const byEmail = people.filter((p) => p.email.toLowerCase() === wanted);
    const found = byEmail.length ? byEmail : people.filter((p) => p.name.trim().toLowerCase() === wanted);
    if (found.length === 0) return { ok: false, error: `"${who}" is not one of ${among}. Use their email address, or their full name as Docket shows it.` };
    if (found.length > 1) return { ok: false, error: `More than one of ${among} is called "${who}". Use their email address.` };
    if (!ids.includes(found[0].id)) ids.push(found[0].id);
  }
  return { ok: true, ids };
}

/** The refusal when a form has required fields an assistant does not fill in, naming them; null when it has none. */
export function requiredFieldsRefusal(what: string, labels: readonly string[]): string | null {
  if (labels.length === 0) return null;
  const named = labels.map((label) => `"${label}"`).join(", ");
  return `The ${what} form has required ${labels.length === 1 ? "field" : "fields"} an assistant can't fill in: ${named}. Add the ${what} in Docket instead.`;
}

/** Text cut to the most one read gives, and whether it was cut. */
export function capText(text: string, max = MAX_FILE_TEXT): { text: string; cut: boolean } {
  return text.length > max ? { text: text.slice(0, max), cut: true } : { text, cut: false };
}

/** The link that opens a file in Docket on Windows, as the app's Copy Link makes it. */
export function fileLink(file: { record: unknown; id: unknown; recordId: unknown; folderId?: unknown; familyId?: unknown }): string {
  const part = (value: unknown) => encodeURIComponent(String(value));
  return `docket://open?record=${part(file.record)}&id=${part(file.id)}&recordId=${part(file.recordId)}` +
    (typeof file.folderId === "string" && file.folderId ? `&folderId=${part(file.folderId)}` : "") +
    (typeof file.familyId === "string" && file.familyId ? `&familyId=${part(file.familyId)}` : "");
}

/** The link that opens a card in Docket on Windows. */
export const cardLink = (boardId: string, cardId: string) =>
  `docket://open?kind=card&id=${encodeURIComponent(cardId)}&record=board&recordId=${encodeURIComponent(boardId)}`;

/** What each ability lets an assistant do, for the model. */
const CAN: Readonly<Record<AssistantAbility, string>> = {
  "files.find": "find files and their details",
  "files.read": "read a file's text",
  "files.upload": "upload new files and new versions",
  "files.organise": "rename and move files",
  "places.see": "list clients, engagements and folders",
  "places.folders": "add folders",
  "places.records": "add clients and engagements",
  "boards.see": "find and read boards and cards",
  "boards.comment": "comment on cards",
  "boards.cards": "add and change cards",
  "boards.create": "add boards",
};

/** What the model is told Docket is, in the organisation's own words for its levels, and what is switched on. */
export function assistantInstructions(
  terms: { client: string; clients: string; engagement: string; engagements: string; folders: string },
  abilities: readonly AssistantAbility[],
): string {
  const lower = (word: string) => word.toLowerCase();
  const can = abilities.map((ability) => CAN[ability]);
  const changes = TOOLS.some((tool) => tool.changes && abilities.includes(tool.ability));
  return `Docket is where this organisation keeps its documents. Files belong to ${lower(terms.clients)} and their ${lower(terms.engagements)} ` +
    `(the tools call them clients and engagements), sit in ${lower(terms.folders)}, and have versions, a category, a status ` +
    `(Draft, Final, Signed) and an approval. Work is tracked on boards of cards, each card in a stage. You act as the signed-in person ` +
    `and see and do only what they may. ` +
    (can.length ? `The organisation lets assistants ${can.join(", ")}.` : "The organisation has switched nothing on for assistants.") +
    (abilities.includes("files.find") ? " Give the docket:// link so the person can open a file." : "") +
    (changes ? " Say what you changed. Nothing can be deleted, archived or approved here." : " Nothing can be changed here.");
}
