// Turning a published template version into a draft document: checking the
// form's values, choosing the sections, filling the placeholders and building
// the reference number. Pure, so the tests run this file.
import type { CallerTeams } from "./permissions.ts";
import { type FieldDef, isBuiltinPlaceholder, type Section } from "./template-rules.ts";

export const GENERATED_DOCUMENT_STATUSES = ["draft", "in_review", "approved", "rejected", "final", "superseded"] as const;

const MAX_TEXT = 2000;
const MAX_LONG_TEXT = 20000;
const MAX_ROWS = 200;
const PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,62})\}/g;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export type FieldValue = string | number | boolean | string[] | Record<string, string | number>[] | null;

/** The fields the form asks for: the version's, minus the built-ins. */
export function formFields(fields: readonly FieldDef[]): FieldDef[] {
  return fields.filter((f) => !isBuiltinPlaceholder(f.key));
}

function isRealDate(value: string): boolean {
  return DATE_RE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function isBlank(value: FieldValue): boolean {
  return value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** One table's rows, each cell checked against its column. */
function cleanRows(field: FieldDef, raw: unknown): Result<Record<string, string | number>[]> {
  if (raw === null || raw === undefined) return ok([]);
  if (!Array.isArray(raw)) return fail(`${field.label} must be a list of rows.`);
  if (raw.length > MAX_ROWS) return fail(`${field.label} can have at most ${MAX_ROWS} rows.`);
  const columns = (Array.isArray(field.config.columns) ? field.config.columns : []) as Record<string, unknown>[];
  const rows: Record<string, string | number>[] = [];
  for (const item of raw) {
    const cells = (item ?? {}) as Record<string, unknown>;
    const row: Record<string, string | number> = {};
    for (const col of columns) {
      const key = String(col.key);
      const cell = cells[key];
      if (cell === null || cell === undefined || cell === "") continue;
      if (col.type === "number" || col.type === "currency") {
        const n = typeof cell === "number" ? cell : Number(cell);
        if (!Number.isFinite(n)) return fail(`${field.label}: ${col.label} must be a number.`);
        row[key] = n;
      } else if (col.type === "date") {
        if (typeof cell !== "string" || !isRealDate(cell)) return fail(`${field.label}: ${col.label} must be a date.`);
        row[key] = cell;
      } else {
        if (typeof cell !== "string" || cell.length > MAX_TEXT) return fail(`${field.label}: ${col.label} is too long.`);
        const options = Array.isArray(col.options) ? (col.options as string[]) : null;
        if (col.type === "select" && options && !options.includes(cell)) {
          return fail(`${field.label}: ${col.label} must be one of its options.`);
        }
        row[key] = cell.trim();
      }
    }
    rows.push(row);
  }
  const minRows = Number(field.config.min_rows ?? 0);
  if (rows.length < minRows) return fail(`${field.label} needs at least ${minRows} ${minRows === 1 ? "row" : "rows"}.`);
  return ok(rows);
}

/** One field's value, checked against its type. */
function cleanValue(field: FieldDef, raw: unknown): Result<FieldValue> {
  if (field.type === "table") return cleanRows(field, raw);
  if (raw === null || raw === undefined || raw === "") return ok(field.type === "multi_select" ? [] : null);
  switch (field.type) {
    case "text":
    case "textarea": {
      const max = field.type === "text" ? MAX_TEXT : MAX_LONG_TEXT;
      if (typeof raw !== "string" || raw.length > max) return fail(`${field.label} must be text of ${max} characters or fewer.`);
      return ok(raw.trim());
    }
    case "number":
    case "currency": {
      const n = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(n)) return fail(`${field.label} must be a number.`);
      return ok(n);
    }
    case "date":
      if (typeof raw !== "string" || !isRealDate(raw)) return fail(`${field.label} must be a date.`);
      return ok(raw);
    case "select":
      if (typeof raw !== "string" || !field.options.includes(raw)) return fail(`${field.label} must be one of its options.`);
      return ok(raw);
    case "multi_select": {
      if (!Array.isArray(raw) || raw.some((v) => typeof v !== "string" || !field.options.includes(v))) {
        return fail(`${field.label} must be picked from its options.`);
      }
      return ok([...new Set(raw as string[])]);
    }
    case "boolean":
      if (typeof raw !== "boolean") return fail(`${field.label} must be yes or no.`);
      return ok(raw);
  }
  return fail(`${field.label} has an unknown type.`);
}

/** Every form value checked, required ones present; unknown keys are dropped. */
export function normalizeFieldValues(fields: readonly FieldDef[], raw: unknown): Result<Record<string, FieldValue>> {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const values: Record<string, FieldValue> = {};
  for (const field of formFields(fields)) {
    const cleaned = cleanValue(field, input[field.key]);
    if (!cleaned.ok) return fail(cleaned.error);
    if (field.required && field.type !== "boolean" && isBlank(cleaned.value)) return fail(`${field.label} is required.`);
    values[field.key] = cleaned.value;
  }
  return ok(values);
}

/** Whether a section goes in: its condition first, then the author's toggle
 *  for a removable one. */
export function sectionIncluded(
  section: Section,
  values: Readonly<Record<string, FieldValue>>,
  toggles: Readonly<Record<string, unknown>>,
): boolean {
  if (section.include_if) {
    const value = values[section.include_if.field];
    const matches = Array.isArray(value)
      ? (value as unknown[]).includes(section.include_if.equals)
      : String(value ?? "") === section.include_if.equals;
    if (!matches) return false;
  }
  if (section.edit_mode === "removable") {
    return typeof toggles[section.key] === "boolean" ? (toggles[section.key] as boolean) : section.default_included;
  }
  return true;
}

/** A yyyy-MM-dd date in one of the organisation's date formats. */
export function formatDay(iso: string, dateFormat: string): string {
  if (!isRealDate(iso)) return iso;
  const [y, m, d] = iso.split("-");
  switch (dateFormat) {
    case "dd/MM/yyyy":
      return `${d}/${m}/${y}`;
    case "MM/dd/yyyy":
      return `${m}/${d}/${y}`;
    case "yyyy-MM-dd":
      return iso;
    default:
      return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
  }
}

/** Thousands grouped with a space, decimals kept as given. */
function groupDigits(n: number, decimals: number): string {
  const [whole, fraction] = Math.abs(n).toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${n < 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
}

export interface FillSettings {
  dateFormat: string;
  currencySymbol: string;
}

/** A value as it reads in the document. */
export function displayValue(field: FieldDef, value: FieldValue, settings: FillSettings): string {
  if (value === null || value === undefined) return "";
  switch (field.type) {
    case "number":
      return groupDigits(Number(value), Number.isInteger(value) ? 0 : 2);
    case "currency":
      return `${settings.currencySymbol} ${groupDigits(Number(value), 2)}`;
    case "date":
      return formatDay(String(value), settings.dateFormat);
    case "boolean":
      return value ? "Yes" : "No";
    case "multi_select":
      return (value as string[]).join(", ");
    default:
      return String(value);
  }
}

/**
 * Text with its placeholders replaced. Built-ins come from the record, fields
 * from the form. A table stays as its placeholder: it's drawn from the field's
 * rows when the document is rendered.
 */
export function fillPlaceholders(
  text: string,
  fields: readonly FieldDef[],
  values: Readonly<Record<string, FieldValue>>,
  builtins: Readonly<Record<string, string>>,
  settings: FillSettings,
): string {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return text.replace(PLACEHOLDER_RE, (whole, key: string) => {
    if (isBuiltinPlaceholder(key)) return builtins[key] ?? "";
    const field = byKey.get(key);
    if (!field) return whole;
    if (field.type === "table") return whole;
    return displayValue(field, values[key] ?? null, settings);
  });
}

export interface MaterialisedSection {
  template_section_key: string;
  sort_order: number;
  title: string;
  original_text: string;
  current_text: string;
  edit_mode: string;
  is_included: boolean;
}

/** Every template section as a document section. Left-out ones are kept,
 *  switched off, so review can still show what was dropped. */
export function materialiseSections(
  sections: readonly Section[],
  fields: readonly FieldDef[],
  values: Readonly<Record<string, FieldValue>>,
  toggles: Readonly<Record<string, unknown>>,
  builtins: Readonly<Record<string, string>>,
  settings: FillSettings,
): MaterialisedSection[] {
  return sections.map((s, i) => {
    const text = fillPlaceholders(s.body, fields, values, builtins, settings);
    return {
      template_section_key: s.key,
      sort_order: i,
      title: fillPlaceholders(s.title, fields, values, builtins, settings),
      original_text: text,
      current_text: text,
      edit_mode: s.edit_mode,
      is_included: sectionIncluded(s, values, toggles),
    };
  });
}

// Reference numbers

export const DEFAULT_REFERENCE_PATTERN = "{prefix}-{category}-{year}-{seq}";
const PATTERN_TOKENS = ["prefix", "client", "category", "year", "seq"];

/** Why a team's reference pattern can't be used; null when it can. */
export function referencePatternError(pattern: string): string | null {
  if (!pattern.trim()) return "A reference pattern is required.";
  if (pattern.length > 100) return "A reference pattern must be 100 characters or fewer.";
  if (!pattern.includes("{seq}")) return "A reference pattern needs {seq}, the running number.";
  for (const match of pattern.matchAll(/\{([^}]*)\}/g)) {
    if (!PATTERN_TOKENS.includes(match[1])) return `{${match[1]}} isn't a reference token. Use ${PATTERN_TOKENS.map((t) => `{${t}}`).join(", ")}.`;
  }
  if (/[^A-Za-z0-9{}\-_/.]/.test(pattern.replace(/\{[a-z]+\}/g, ""))) {
    return "A reference pattern can only add letters, digits, hyphens, slashes, dots and underscores.";
  }
  return null;
}

export interface ReferenceParts {
  prefix: string;
  client: string;
  category: string;
  year: number;
  seq: number;
}

/**
 * The running number restarts for each combination of the parts the pattern
 * shows, so a pattern without {year} never restarts and one without
 * {category} counts across categories.
 */
export function sequenceScope(pattern: string, parts: Pick<ReferenceParts, "category" | "year">) {
  return {
    category: pattern.includes("{category}") ? parts.category : "",
    year: pattern.includes("{year}") ? parts.year : 0,
  };
}

/** The reference, with empty parts and the separators around them dropped. */
export function formatReference(pattern: string, parts: ReferenceParts): string {
  // The client's short name, squeezed to capitals and digits so it reads as a code.
  const client = parts.client.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 12);
  const filled = pattern
    .replaceAll("{prefix}", parts.prefix)
    .replaceAll("{client}", client)
    .replaceAll("{category}", parts.category)
    .replaceAll("{year}", String(parts.year))
    .replaceAll("{seq}", String(parts.seq).padStart(4, "0"));
  return filled.replace(/([-_/.])[-_/.]+/g, "$1").replace(/^[-_/.]+|[-_/.]+$/g, "");
}

// Who sees and removes a document, after the access role has said yes

export const LEVEL_OWN = 1;
export const LEVEL_ALL = 2;

/** All on Documents sees your teams' documents, Own the ones you created. */
export function canSeeDocument(
  caller: CallerTeams,
  level: number,
  callerId: string,
  doc: { team_id: string; created_by: string | null },
): boolean {
  if (caller.globalAdmin) return true;
  if (level >= LEVEL_ALL && caller.teamIds.includes(doc.team_id)) return true;
  return level >= LEVEL_OWN && doc.created_by === callerId;
}

/** A draft goes for good, and only by its author or a team admin. */
export function draftDeleteError(
  caller: CallerTeams,
  callerId: string,
  doc: { team_id: string; created_by: string | null; status: string },
): string | null {
  if (doc.status !== "draft") return "Only a draft can be deleted.";
  if (caller.globalAdmin || doc.created_by === callerId || caller.adminTeamIds.includes(doc.team_id)) return null;
  return "Only its author or a team admin can delete this draft.";
}

/**
 * A table field's rows as a Markdown table, with a totals row when the
 * template totals any column. Pipes in cells are escaped so they can't split
 * a cell.
 */
export function tableMarkdown(field: FieldDef, rows: readonly Record<string, string | number>[], settings: FillSettings): string {
  const columns = (Array.isArray(field.config.columns) ? field.config.columns : []) as { key: string; label: string; type: string }[];
  if (columns.length === 0) return "";
  const totals = (Array.isArray(field.config.show_totals) ? field.config.show_totals : []) as string[];
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const cell = (type: string, value: string | number | undefined) => {
    if (value === undefined || value === "") return "";
    if (type === "currency") return `${settings.currencySymbol} ${groupDigits(Number(value), 2)}`;
    if (type === "number") return groupDigits(Number(value), Number.isInteger(value) ? 0 : 2);
    if (type === "date") return formatDay(String(value), settings.dateFormat);
    return String(value);
  };
  const lines = [
    `| ${columns.map((c) => esc(c.label)).join(" | ")} |`,
    `| ${columns.map((c) => (c.type === "number" || c.type === "currency" ? "---:" : "---")).join(" | ")} |`,
    ...rows.map((r) => `| ${columns.map((c) => esc(cell(c.type, r[c.key]))).join(" | ")} |`),
  ];
  if (totals.length && rows.length) {
    lines.push(`| ${columns.map((c, i) => {
      if (totals.includes(c.key)) return `**${cell(c.type, rows.reduce((sum, r) => sum + (Number(r[c.key]) || 0), 0))}**`;
      return i === 0 ? "**Total**" : "";
    }).join(" | ")} |`);
  }
  return `\n${lines.join("\n")}\n`;
}

/** Section text with its table placeholders drawn as tables, for reading. */
export function drawTables(
  text: string,
  fields: readonly FieldDef[],
  values: Readonly<Record<string, FieldValue>>,
  settings: FillSettings,
): string {
  const tables = new Map(fields.filter((f) => f.type === "table").map((f) => [f.key, f]));
  return text.replace(PLACEHOLDER_RE, (whole, key: string) => {
    const field = tables.get(key);
    if (!field) return whole;
    return tableMarkdown(field, (values[key] ?? []) as Record<string, string | number>[], settings);
  });
}
