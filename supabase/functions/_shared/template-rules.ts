// What a template is: its sections, the fields its placeholders imply, what
// may be published and who may edit it. Only imports import-free types so the
// tests run this file; the client mirrors the vocabularies in
// src/lib/constants.ts (drift-tested).
import type { CallerTeams } from "./permissions.ts";

export const TEMPLATE_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "currency",
  "date",
  "select",
  "multi_select",
  "boolean",
  "table",
] as const;
export type TemplateFieldType = (typeof TEMPLATE_FIELD_TYPES)[number];

// open: edit directly and by AI instruction. ai_only: AI instructions only.
// locked: nothing but its placeholder values. removable: on or off at
// generation, never altered.
export const EDIT_MODES = ["open", "ai_only", "locked", "removable"] as const;
export type EditMode = (typeof EDIT_MODES)[number];

export const TEMPLATE_STATUSES = ["draft", "published", "archived"] as const;
export const TEMPLATE_SCOPES = ["organisation", "team"] as const;

/** A table column's own types: the cells a rate table needs. */
export const TABLE_COLUMN_TYPES = ["text", "number", "currency", "select", "date"] as const;
/** Where a select column may draw its options from instead of a fixed list. */
export const TABLE_COLUMN_SOURCES = ["rate_card_roles", "rate_card_levels"] as const;

export const MAX_SECTIONS = 200;
export const MAX_SECTION_BODY = 20000;
export const MAX_FIELDS = 200;
const MAX_OPTIONS = 100;
const MAX_COLUMNS = 20;

const KEY_RE = /^[a-z][a-z0-9_]{0,62}$/;
// A placeholder is {snake_case_key}. Anything else in braces is just text.
const PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,62})\}/g;

export interface IncludeIf {
  field: string;
  equals: string;
}

export interface Section {
  key: string;
  title: string;
  body: string;
  edit_mode: EditMode;
  default_included: boolean;
  include_if: IncludeIf | null;
}

export interface FieldDef {
  key: string;
  label: string;
  type: TemplateFieldType;
  required: boolean;
  default_value: string;
  help_text: string;
  options: string[];
  config: Record<string, unknown>;
  sort_order: number;
  is_orphaned: boolean;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** "contract_type" reads as "Contract Type". */
export function labelFromKey(key: string): string {
  return key
    .split("_")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

// Placeholders the app fills from the document's record when it's created, so
// they never become form fields.
export const BUILTIN_PLACEHOLDERS = [
  "client_name",
  "client_registered_name",
  "client_registration_number",
  "client_tax_number",
  "client_address",
  "client_city",
  "client_province",
  "client_postal_code",
  "our_registered_name",
  "our_registration_number",
  "our_tax_number",
  "our_address",
  "our_city",
  "our_province",
  "our_postal_code",
  "engagement_name",
  "reference_number",
  "document_date",
] as const;

export function isBuiltinPlaceholder(key: string): boolean {
  return (BUILTIN_PLACEHOLDERS as readonly string[]).includes(key);
}

/** The placeholders that need a form field: every one but the built-ins. */
export function fieldPlaceholders(sections: readonly Pick<Section, "body">[]): string[] {
  return extractPlaceholders(sections).filter((key) => !isBuiltinPlaceholder(key));
}

/** Every placeholder key in the body, in the order it first appears. */
export function extractPlaceholders(sections: readonly Pick<Section, "body">[]): string[] {
  const seen: string[] = [];
  for (const section of sections) {
    for (const match of section.body.matchAll(PLACEHOLDER_RE)) {
      if (!seen.includes(match[1])) seen.push(match[1]);
    }
  }
  return seen;
}

/** The body as clean sections, or why it is refused. */
export function normalizeSections(raw: unknown): Result<Section[]> {
  if (!Array.isArray(raw)) return fail("Sections must be a list.");
  if (raw.length > MAX_SECTIONS) return fail(`A template can have at most ${MAX_SECTIONS} sections.`);
  const keys = new Set<string>();
  const sections: Section[] = [];
  for (const item of raw) {
    const s = (item ?? {}) as Record<string, unknown>;
    const key = str(s.key);
    if (!KEY_RE.test(key)) return fail(`Section key "${key}" must be lowercase letters, digits and underscores.`);
    if (keys.has(key)) return fail(`Two sections share the key "${key}".`);
    keys.add(key);
    const title = str(s.title);
    if (!title || title.length > 200) return fail("Every section needs a title of 200 characters or fewer.");
    const body = typeof s.body === "string" ? s.body : "";
    if (body.length > MAX_SECTION_BODY) return fail(`"${title}" is longer than ${MAX_SECTION_BODY} characters.`);
    const mode = str(s.edit_mode);
    if (!(EDIT_MODES as readonly string[]).includes(mode)) return fail(`"${title}" has an unknown edit mode.`);
    let includeIf: IncludeIf | null = null;
    if (s.include_if !== null && s.include_if !== undefined) {
      const c = s.include_if as Record<string, unknown>;
      const field = str(c.field);
      if (!KEY_RE.test(field) || typeof c.equals !== "string" || c.equals.length > 200) {
        return fail(`"${title}" has an include-if condition that is not a field and a value.`);
      }
      includeIf = { field, equals: c.equals };
    }
    sections.push({
      key,
      title,
      body,
      edit_mode: mode as EditMode,
      default_included: s.default_included !== false,
      include_if: includeIf,
    });
  }
  return ok(sections);
}

/** A table field's columns and rules, or why they are refused. */
export function normalizeTableConfig(raw: unknown): Result<Record<string, unknown>> {
  const c = (raw ?? {}) as Record<string, unknown>;
  const rawColumns = Array.isArray(c.columns) ? c.columns : [];
  if (rawColumns.length === 0) return fail("A table needs at least one column.");
  if (rawColumns.length > MAX_COLUMNS) return fail(`A table can have at most ${MAX_COLUMNS} columns.`);
  const keys = new Set<string>();
  const columns: Record<string, unknown>[] = [];
  for (const item of rawColumns) {
    const col = (item ?? {}) as Record<string, unknown>;
    const key = str(col.key);
    if (!KEY_RE.test(key)) return fail(`Column key "${key}" must be lowercase letters, digits and underscores.`);
    if (keys.has(key)) return fail(`Two columns share the key "${key}".`);
    keys.add(key);
    const label = str(col.label);
    if (!label || label.length > 100) return fail("Every column needs a label of 100 characters or fewer.");
    const type = str(col.type);
    if (!(TABLE_COLUMN_TYPES as readonly string[]).includes(type)) return fail(`Column "${label}" has an unknown type.`);
    const column: Record<string, unknown> = { key, label, type };
    if (type === "select") {
      const source = str(col.source);
      if (source) {
        if (!(TABLE_COLUMN_SOURCES as readonly string[]).includes(source)) return fail(`Column "${label}" has an unknown source.`);
        column.source = source;
      } else {
        const options = cleanOptions(col.options);
        if (!options.ok) return fail(`Column "${label}": ${options.error}`);
        if (options.value.length === 0) return fail(`Column "${label}" needs options or a source.`);
        column.options = options.value;
      }
    }
    columns.push(column);
  }
  const minRows = Number(c.min_rows ?? 0);
  if (!Number.isInteger(minRows) || minRows < 0 || minRows > 100) return fail("Minimum rows must be a whole number from 0 to 100.");
  const totals = Array.isArray(c.show_totals) ? c.show_totals.map(str) : [];
  for (const key of totals) {
    const col = columns.find((x) => x.key === key);
    if (!col || (col.type !== "number" && col.type !== "currency")) {
      return fail("Totals can only be shown for number and currency columns.");
    }
  }
  return ok({ columns, allow_add_rows: c.allow_add_rows !== false, min_rows: minRows, show_totals: [...new Set(totals)] });
}

function cleanOptions(raw: unknown): Result<string[]> {
  if (!Array.isArray(raw)) return ok([]);
  const options = [...new Set(raw.map(str).filter(Boolean))];
  if (options.length > MAX_OPTIONS) return fail(`At most ${MAX_OPTIONS} options.`);
  if (options.some((o) => o.length > 200)) return fail("Options must be 200 characters or fewer.");
  return ok(options);
}

/** One field's editable metadata, checked. The key is the field's identity
 *  and isn't edited. */
export function normalizeFieldEdit(key: string, raw: unknown): Result<Omit<FieldDef, "sort_order" | "is_orphaned">> {
  const f = (raw ?? {}) as Record<string, unknown>;
  const label = str(f.label) || labelFromKey(key);
  if (label.length > 200) return fail(`The label for {${key}} is too long.`);
  const type = str(f.type) || "text";
  if (!(TEMPLATE_FIELD_TYPES as readonly string[]).includes(type)) return fail(`{${key}} has an unknown type.`);
  const defaultValue = typeof f.default_value === "string" ? f.default_value : "";
  if (defaultValue.length > 5000) return fail(`The default for {${key}} is too long.`);
  const helpText = str(f.help_text);
  if (helpText.length > 1000) return fail(`The help text for {${key}} is too long.`);
  let options: string[] = [];
  if (type === "select" || type === "multi_select") {
    const cleaned = cleanOptions(f.options);
    if (!cleaned.ok) return fail(`{${key}}: ${cleaned.error}`);
    options = cleaned.value;
  }
  let config: Record<string, unknown> = {};
  if (type === "table") {
    const cleaned = normalizeTableConfig(f.config);
    if (!cleaned.ok) return fail(`{${key}}: ${cleaned.error}`);
    config = cleaned.value;
  }
  return ok({
    key,
    label,
    type: type as TemplateFieldType,
    required: f.required === true,
    default_value: defaultValue,
    help_text: helpText,
    options,
    config,
  });
}

/** A new placeholder's field: text, labelled from its key. */
export function defaultField(key: string, sortOrder: number): FieldDef {
  return {
    key,
    label: labelFromKey(key),
    type: "text",
    required: false,
    default_value: "",
    help_text: "",
    options: [],
    config: {},
    sort_order: sortOrder,
    is_orphaned: false,
  };
}

/**
 * The order of the live fields (the input form follows it). An explicit
 * `order` from the editor wins; otherwise saved fields keep their place and
 * new placeholders' fields go after them, in body order.
 */
export function orderFieldKeys(
  placeholderKeys: readonly string[],
  savedOrder: ReadonlyMap<string, number>,
  order: readonly string[],
): string[] {
  const rank = (key: string, i: number): [number, number] => {
    const explicit = order.indexOf(key);
    if (explicit >= 0) return [0, explicit];
    const saved = savedOrder.get(key);
    return saved !== undefined ? [1, saved] : [2, i];
  };
  return placeholderKeys
    .map((key, i) => ({ key, r: rank(key, i) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1])
    .map((x) => x.key);
}

/**
 * The field set after a save. The body's placeholders decide which fields
 * exist: a new placeholder gets a default field, and a field whose placeholder
 * left the body is kept and flagged orphaned unless the author confirmed
 * deleting it. Metadata edits for keys the body doesn't use create nothing.
 * Order: see orderFieldKeys.
 */
export function reconcileFields(
  current: readonly FieldDef[],
  placeholderKeys: readonly string[],
  edits: Readonly<Record<string, unknown>>,
  confirmDeleteKeys: readonly string[],
  order: readonly string[] = [],
): Result<FieldDef[]> {
  if (placeholderKeys.length > MAX_FIELDS) return fail(`A template can have at most ${MAX_FIELDS} fields.`);
  const byKey = new Map(current.map((f) => [f.key, f]));
  const fields: FieldDef[] = [];
  const apply = (base: FieldDef): Result<FieldDef> => {
    if (!(base.key in edits)) return ok(base);
    const edited = normalizeFieldEdit(base.key, edits[base.key]);
    return edited.ok ? ok({ ...base, ...edited.value }) : fail(edited.error);
  };
  const savedOrder = new Map(current.filter((f) => !f.is_orphaned).map((f) => [f.key, f.sort_order]));
  orderFieldKeys(placeholderKeys, savedOrder, order).forEach((key, i) => {
    fields.push({ ...(byKey.get(key) ?? defaultField(key, i)), sort_order: i, is_orphaned: false });
  });
  for (const field of current) {
    if (placeholderKeys.includes(field.key) || confirmDeleteKeys.includes(field.key)) continue;
    fields.push({ ...field, sort_order: placeholderKeys.length + fields.length, is_orphaned: true });
  }
  const out: FieldDef[] = [];
  for (const field of fields) {
    const applied = apply(field);
    if (!applied.ok) return fail(applied.error);
    out.push(applied.value);
  }
  return ok(out);
}

/** Why the draft cannot publish yet; empty when it can. */
export function publishBlockers(sections: readonly Section[], fields: readonly FieldDef[]): string[] {
  const blockers: string[] = [];
  if (sections.length === 0) blockers.push("The template has no sections.");
  for (const f of fields.filter((x) => x.is_orphaned)) {
    blockers.push(`{${f.key}} is no longer in the body. Restore the placeholder or delete the field.`);
  }
  const live = new Set(fields.filter((f) => !f.is_orphaned).map((f) => f.key));
  for (const s of sections) {
    if (s.include_if && !live.has(s.include_if.field)) {
      blockers.push(`"${s.title}" is included only if {${s.include_if.field}}, which is not a field of this template.`);
    }
  }
  for (const f of fields) {
    if (f.type === "table" && !Array.isArray(f.config.columns)) blockers.push(`{${f.key}} is a table with no columns.`);
    if ((f.type === "select" || f.type === "multi_select") && f.options.length === 0) {
      blockers.push(`{${f.key}} is a list with no options.`);
    }
  }
  return blockers;
}

type Snapshot = { body: readonly Section[]; fields: readonly Pick<FieldDef, "key" | "label" | "type" | "required" | "default_value" | "help_text" | "options" | "config">[] };

/** What publishing would change, line by line, for the confirmation. Against
 *  nothing, it's the first version. */
export function changeSummary(previous: Snapshot | null, next: Snapshot): string[] {
  if (!previous) return ["First version."];
  const lines: string[] = [];
  const prevSections = new Map(previous.body.map((s) => [s.key, s]));
  const nextSections = new Map(next.body.map((s) => [s.key, s]));
  for (const s of next.body) {
    const before = prevSections.get(s.key);
    if (!before) lines.push(`Section added: ${s.title}`);
    else if (JSON.stringify(before) !== JSON.stringify(s)) lines.push(`Section changed: ${s.title}`);
  }
  for (const s of previous.body) if (!nextSections.has(s.key)) lines.push(`Section removed: ${s.title}`);
  const order = (b: readonly Section[]) => b.map((s) => s.key).filter((k) => prevSections.has(k) && nextSections.has(k)).join();
  if (order(previous.body) !== order(next.body)) lines.push("Sections reordered.");
  const prevFields = new Map(previous.fields.map((f) => [f.key, f]));
  const nextFields = new Map(next.fields.map((f) => [f.key, f]));
  // The form's order is part of the template too.
  const fieldOrder = (fs: Snapshot["fields"]) => fs.map((f) => f.key).filter((k) => prevFields.has(k) && nextFields.has(k)).join();
  if (fieldOrder(previous.fields) !== fieldOrder(next.fields)) lines.push("Fields reordered.");
  const comparable = (f: Snapshot["fields"][number]) =>
    JSON.stringify([f.label, f.type, f.required, f.default_value, f.help_text, f.options, f.config]);
  for (const f of next.fields) {
    const before = prevFields.get(f.key);
    if (!before) lines.push(`Field added: ${f.label}`);
    else if (comparable(before) !== comparable(f)) lines.push(`Field changed: ${f.label}`);
  }
  for (const f of previous.fields) if (!nextFields.has(f.key)) lines.push(`Field removed: ${f.label}`);
  return lines.length ? lines : ["No changes since the last version."];
}

/** On a forked template only a global admin changes a section's edit mode;
 *  a fork's locked sections stay locked. */
export function forkEditModeError(
  previous: readonly Section[],
  next: readonly Section[],
  isFork: boolean,
  globalAdmin: boolean,
): string | null {
  if (!isFork || globalAdmin) return null;
  const before = new Map(previous.map((s) => [s.key, s.edit_mode]));
  for (const s of next) {
    const mode = before.get(s.key);
    if (mode !== undefined && mode !== s.edit_mode) {
      return `Only a global admin can change the edit mode of "${s.title}" on a forked template.`;
    }
  }
  return null;
}

// Who may do what, after the access role has said yes

export interface TemplateScope {
  scope: string;
  team_id: string | null;
}

/** Organisation templates for everyone; team templates for their team and
 *  global admins. */
export function canSeeTemplate(caller: CallerTeams, t: TemplateScope): boolean {
  return t.scope === "organisation" || caller.globalAdmin || (t.team_id !== null && caller.teamIds.includes(t.team_id));
}

/** Global admins edit any template; team admins their own team's. */
export function templateEditError(caller: CallerTeams, t: TemplateScope): string | null {
  if (caller.globalAdmin) return null;
  if (t.scope === "team" && t.team_id !== null && caller.adminTeamIds.includes(t.team_id)) return null;
  return t.scope === "organisation"
    ? "Only a global admin can change an organisation template."
    : "Only a team admin of this template's team can change it.";
}
