// Checking what an assistant's tool is sent, against the fields mcp-tools.ts gives it. Free of the database, so
// the tests run this file.
import { isIsoDateString, isUuid } from "./validation.ts";
import { ASSISTANT_ABILITIES, type AssistantAbility } from "./assistants.ts";
import { type Field, MAX_ANSWER, MAX_ANSWERS, TOOLS } from "./mcp-tools.ts";

type Value = string | number | boolean | string[] | Record<string, string> | ToolArgs[] | undefined;
export type ToolArgs = { [key: string]: Value };

const given = (...values: unknown[]) => values.filter((v) => v !== undefined).length;
const dayOrNone = (value: unknown) => value === undefined || value === "none" || isIsoDateString(value);

/** The checks that need more than one argument; null when they pass. */
function together(name: string, out: ToolArgs): string | null {
  switch (name) {
    case "list_folders":
    case "list_categories":
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      return name === "list_folders" && !out.clientId && !out.engagementId ? "Give either clientId or engagementId." : null;
    case "create_folder":
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      return !out.clientId && !out.engagementId && !out.parentFolderId ? "Say where the folder goes: clientId, engagementId or parentFolderId." : null;
    case "move_file":
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      return !out.clientId && !out.engagementId && !out.folderId ? "Say where the file goes: clientId, engagementId or folderId." : null;
    case "upload_file": {
      if (given(out.text, out.base64) !== 1) return "Give the content as text or as base64, one of them.";
      if (out.fileId) {
        if (given(out.status, out.reference, out.effectiveFrom, out.effectiveTo, out.note, out.fields) > 0) {
          return "A new version keeps its file's details: give only fileId and the content, then use update_file_details.";
        }
        return given(out.clientId, out.engagementId, out.folderId, out.name, out.category) > 0
          ? "A new version keeps its file's name, place and details: give only fileId and the content."
          : null;
      }
      if (out.clientId && out.engagementId) return "Give clientId or engagementId, not both.";
      if (!out.clientId && !out.engagementId && !out.folderId) return "Say where the new file goes: clientId, engagementId or folderId. For a new version, give fileId.";
      if (!out.name) return "A new file needs a name.";
      if (!out.category) return "A new file needs a category.";
      if (!dayOrNone(out.effectiveFrom) || !dayOrNone(out.effectiveTo) || out.effectiveFrom === "none" || out.effectiveTo === "none") {
        return "effectiveFrom and effectiveTo must be dates as YYYY-MM-DD.";
      }
      return null;
    }
    case "update_file_details":
      if (given(out.category, out.status, out.reference, out.effectiveFrom, out.effectiveTo, out.note, out.fields) === 0) return "Give at least one thing to change.";
      return !dayOrNone(out.effectiveFrom) || !dayOrNone(out.effectiveTo) ? 'effectiveFrom and effectiveTo must be dates as YYYY-MM-DD, or "none".' : null;
    case "update_client":
      return given(out.name, out.fields) === 0 ? "Give at least one thing to change." : null;
    case "update_engagement":
      return given(out.name, out.type, out.status, out.fields) === 0 ? "Give at least one thing to change." : null;
    case "list_cards":
      return (out.dueFrom !== undefined && !isIsoDateString(out.dueFrom)) || (out.dueTo !== undefined && !isIsoDateString(out.dueTo))
        ? "dueFrom and dueTo must be dates as YYYY-MM-DD."
        : null;
    case "create_card":
    case "create_cards.card":
      return out.dueDate !== undefined && !isIsoDateString(out.dueDate) ? "dueDate must be a date as YYYY-MM-DD." : null;
    case "update_card": {
      if (given(out.title, out.description, out.stage, out.priority, out.status, out.dueDate, out.assign, out.unassign, out.addLabels, out.removeLabels) === 0) {
        return "Give at least one thing to change.";
      }
      if (!dayOrNone(out.dueDate)) return 'dueDate must be a date as YYYY-MM-DD, or "none".';
      const both = (on: unknown, off: unknown) => {
        const taken = ((off ?? []) as string[]).map((p) => p.toLowerCase());
        return ((on ?? []) as string[]).find((p) => taken.includes(p.toLowerCase()));
      };
      const person = both(out.assign, out.unassign);
      if (person) return `"${person}" can't be both assigned and unassigned.`;
      const label = both(out.addLabels, out.removeLabels);
      return label ? `"${label}" can't be both added and removed.` : null;
    }
    case "add_checklist_item":
      return out.dueDate !== undefined && !isIsoDateString(out.dueDate) ? "dueDate must be a date as YYYY-MM-DD." : null;
    case "update_checklist_item":
      if (given(out.done, out.text, out.assign, out.dueDate) === 0) return "Give at least one thing to change.";
      return !dayOrNone(out.dueDate) ? 'dueDate must be a date as YYYY-MM-DD, or "none".' : null;
    case "update_board":
      if (given(out.name, out.clientId, out.engagementId, out.unlink) === 0) return "Give at least one thing to change.";
      if (out.unlink === true && (out.clientId || out.engagementId)) return "Give unlink, or a client or engagement, not both.";
      return null;
    case "update_stage":
      return given(out.name, out.position, out.done, out.limit, out.limitHolds) === 0 ? "Give at least one thing to change." : null;
    case "update_label":
      return given(out.name, out.colour) === 0 ? "Give a new name or colour." : null;
    case "search_audit_log":
      if (out.teamId && out.engagementId) return "Give teamId or engagementId, not both.";
      if ((out.from !== undefined && !isIsoDateString(out.from)) || (out.to !== undefined && !isIsoDateString(out.to))) return "from and to must be dates as YYYY-MM-DD.";
      return out.from !== undefined && out.to !== undefined && String(out.from) > String(out.to) ? "from must not be after to." : null;
    case "get_insights":
      if ((out.from === undefined) !== (out.to === undefined)) return "Give from and to together.";
      if (out.from !== undefined && out.days !== undefined) return "Give days or from and to, not both.";
      if (out.from !== undefined && (!isIsoDateString(out.from) || !isIsoDateString(out.to))) return "from and to must be dates as YYYY-MM-DD.";
      return out.from !== undefined && String(out.from) > String(out.to) ? "from must not be after to." : null;
    default:
      return null;
  }
}

/** Fields' values as sent, each checked against what it takes: the values, or why not. `at` names an item of a list. */
function parseFields(
  fields: Record<string, Field>,
  args: Record<string, unknown>,
  name: string,
  abilities: readonly AssistantAbility[],
  at = "",
): { ok: true; args: ToolArgs } | { ok: false; error: string } {
  const out: ToolArgs = {};
  const no = (error: string) => ({ ok: false as const, error: `${at}${error}` });
  for (const [key, field] of Object.entries(fields)) {
    const raw = args[key];
    const missing = raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "") || (Array.isArray(raw) && raw.length === 0) ||
      (field.kind === "answers" && raw && typeof raw === "object" && !Array.isArray(raw) && Object.keys(raw).length === 0);
    if (missing) {
      if (field.required) return no(`${key} is required.`);
      continue;
    }
    if (field.needs && !abilities.includes(field.needs)) return no(`${key} can't be given: the organisation hasn't let assistants change file details.`);
    if (field.kind === "id") {
      if (!isUuid(raw)) return no(`${key} must be an id Docket gave.`);
      out[key] = (raw as string).trim().toLowerCase();
    } else if (field.kind === "count") {
      const n = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
      if (typeof n !== "number" || !Number.isInteger(n) || n < (field.min ?? 0) || n > (field.max ?? Number.MAX_SAFE_INTEGER)) {
        return no(`${key} must be a whole number from ${field.min ?? 0} to ${field.max}.`);
      }
      out[key] = n;
    } else if (field.kind === "flag") {
      const flag = raw === "true" ? true : raw === "false" ? false : raw;
      if (typeof flag !== "boolean") return no(`${key} must be true or false.`);
      out[key] = flag;
    } else if (field.kind === "choice") {
      // A number is taken as its text, so days: 30 is days: "30".
      const value = typeof raw === "string" || typeof raw === "number" ? String(raw).trim().toLowerCase() : "";
      if (!(field.values ?? []).includes(value)) return no(`${key} must be one of: ${(field.values ?? []).join(", ")}.`);
      out[key] = value;
    } else if (field.kind === "list") {
      if (!Array.isArray(raw)) return no(`${key} must be a list.`);
      if (raw.length > (field.items ?? 0)) return no(`${key} can hold at most ${field.items} entries.`);
      const items: string[] = [];
      for (const item of raw) {
        if (typeof item !== "string" || !item.trim()) return no(`Each entry of ${key} must be some text.`);
        if (field.max && item.trim().length > field.max) return no(`Each entry of ${key} must be ${field.max} characters or fewer.`);
        if (!items.some((i) => i.toLowerCase() === item.trim().toLowerCase())) items.push(item.trim());
      }
      out[key] = items;
    } else if (field.kind === "answers") {
      if (typeof raw !== "object" || Array.isArray(raw)) return no(`${key} must be an object of field names and answers.`);
      const entries = Object.entries(raw as Record<string, unknown>);
      if (entries.length > MAX_ANSWERS) return no(`${key} can hold at most ${MAX_ANSWERS} answers.`);
      const answers: Record<string, string> = {};
      for (const [field, value] of entries) {
        const answer = typeof value === "number" || typeof value === "boolean" ? String(value) : value === null ? "" : value;
        if (typeof answer !== "string") return no(`The answer to "${field.slice(0, 100)}" must be text.`);
        if (answer.length > MAX_ANSWER) return no(`The answer to "${field.slice(0, 100)}" must be ${MAX_ANSWER.toLocaleString("en-GB")} characters or fewer.`);
        answers[field.trim()] = answer.trim();
      }
      out[key] = answers;
    } else if (field.kind === "items") {
      if (!Array.isArray(raw)) return no(`${key} must be a list.`);
      if (raw.length > (field.items ?? 0)) return no(`${key} can hold at most ${field.items} entries.`);
      const items: ToolArgs[] = [];
      for (const [i, item] of raw.entries()) {
        const where = `${at}${key} ${i + 1}: `;
        if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false, error: `${where}each entry must be an object.` };
        const unknown = Object.keys(item).find((k) => !(k in (field.item ?? {})));
        if (unknown) return { ok: false, error: `${where}${unknown} isn't something it takes.` };
        const parsed = parseFields(field.item ?? {}, item as Record<string, unknown>, `${name}.card`, abilities, where);
        if (!parsed.ok) return parsed;
        items.push(parsed.args);
      }
      out[key] = items;
    } else {
      if (typeof raw !== "string") return no(`${key} must be text.`);
      // A file's content is kept as it is; everything else is trimmed.
      const text = key === "text" && name === "upload_file" ? raw : raw.trim();
      if (field.max && text.length > field.max) return no(`${key} must be ${field.max.toLocaleString("en-GB")} characters or fewer.`);
      out[key] = text;
    }
  }
  const refused = together(name, out);
  return refused ? no(refused) : { ok: true, args: out };
}

/**
 * What a tool was sent, checked against what it takes: the values, or why not. Words are trimmed; an empty one
 * is left out. `abilities` is what is ticked, for the fields that need another ability.
 */
export function parseToolArgs(
  name: string,
  args: Record<string, unknown>,
  abilities: readonly AssistantAbility[] = ASSISTANT_ABILITIES,
): { ok: true; args: ToolArgs } | { ok: false; error: string } {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { ok: false, error: `Unknown tool: ${name}` };
  return parseFields(tool.fields, args, name, abilities);
}
