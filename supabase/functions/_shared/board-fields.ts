// Boards: a board's extra fields, the columns each is shown or needed in, and templates, which carry them.
// No database here, so the tests run this file. The fields are a form's (document-fields.ts).
import { answerShows, parseCategoryFields, shapeChange, showWhenRefusal, storedFields, type CategoryField } from "./document-fields.ts";
import { parseFormAnswers } from "./form-fields.ts";
import { asRow, type BoardColumn, type BoardLabel, DEFAULT_COLUMNS, id, MAX_BOARD_FIELDS, no, parseColumns, parseLabels, type Raw, type Refused } from "./boards.ts";

// ---------------------------------------------------------------- fields

/**
 * A board's extra fields as sent, checked as a form's are, or why they can't be saved. A field may wait on
 * another of the board's; a board has no fields of its own to wait on. One already saved keeps its shape,
 * as the cards' answers are kept in it.
 */
export function parseBoardFields(raw: unknown, before: readonly CategoryField[]): { ok: true; fields: CategoryField[] } | Refused {
  if (Array.isArray(raw) && raw.length > MAX_BOARD_FIELDS) return no(`A board can have at most ${MAX_BOARD_FIELDS} fields.`);
  const parsed = parseCategoryFields(raw);
  if (!parsed.ok) return parsed;
  const refused = showWhenRefusal(parsed.fields) ?? shapeChange(before, parsed.fields);
  return refused ? no(refused) : parsed;
}

/**
 * The answers a copy of a card starts with: the original's, without the ones that must be the only one of
 * their kind on the board, which a copy can't share.
 */
export function copiedAnswers(fields: readonly CategoryField[], stored: unknown): Record<string, string> {
  const answers = shownAnswers(fields, stored);
  for (const field of fields) {
    if (field.unique) delete answers[field.key];
  }
  return answers;
}

/** A card's answers as the app is sent them: only the ones to fields the board still has. */
export function shownAnswers(fields: readonly CategoryField[], stored: unknown): Record<string, string> {
  const answers: Record<string, string> = {};
  const kept = asRow(stored);
  for (const field of fields) {
    const value = kept[field.key];
    if (typeof value === "string" && value) answers[field.key] = value;
  }
  return answers;
}

// ---------------------------------------------------------------- a field's columns

/**
 * Where one field counts: the columns it shows in (none listed is every column), the columns it is required
 * in as a required field is everywhere, and the columns a card can't leave until it has an answer (none
 * listed is never; leaveAll is every column, the ones added later included). Hidden, it shows in no column,
 * as no columns listed means all of them.
 */
export interface FieldRule {
  columns?: string[];
  add?: string[];
  leave?: string[];
  leaveAll?: true;
  hidden?: true;
}
/** A board's rules, by field key. A field with nothing set has no entry. */
export type FieldRules = Record<string, FieldRule>;

/** The same, as a template keeps them: a column by its place in the board, from 0, as it has no id there. */
export interface TemplateRule {
  columns?: number[];
  add?: number[];
  leave?: number[];
  leaveAll?: true;
  hidden?: true;
}
export type TemplateRules = Record<string, TemplateRule>;

/** One rule with each of its lists passed through `pick`, the empty ones left out; null when nothing is left. */
function ruleOf<To>(raw: unknown, pick: (list: unknown) => To[]): { columns?: To[]; add?: To[]; leave?: To[]; leaveAll?: true; hidden?: true } | null {
  const row = asRow(raw);
  // Hidden, it shows in no column, so its lists mean nothing.
  if (row.hidden === true) return { hidden: true };
  const columns = pick(row.columns);
  const add = pick(row.add);
  // Every column says it all, so the list is not kept beside it.
  const leaveAll = row.leaveAll === true;
  const leave = leaveAll ? [] : pick(row.leave);
  if (columns.length === 0 && add.length === 0 && leave.length === 0 && !leaveAll) return null;
  return {
    ...(columns.length ? { columns } : {}), ...(add.length ? { add } : {}), ...(leave.length ? { leave } : {}),
    ...(leaveAll ? { leaveAll: true as const } : {}),
  };
}

/**
 * A board's rules as stored, read forgivingly: only for the fields it has now and, when `columnIds` is
 * given, only naming columns it still has.
 */
export function storedFieldRules(raw: unknown, fields: readonly CategoryField[], columnIds?: readonly string[]): FieldRules {
  const stored = asRow(raw);
  const pick = (list: unknown) =>
    (Array.isArray(list) ? [...new Set(list.map(id))] : []).filter((c): c is string => c !== null && (!columnIds || columnIds.includes(c)));
  const rules: FieldRules = {};
  for (const field of fields) {
    const rule = ruleOf(stored[field.key], pick);
    if (rule) rules[field.key] = rule;
  }
  return rules;
}

/**
 * A board's rules as sent with its fields, or why they can't be saved: every key one of `fields`, every
 * column one of the board's.
 */
export function parseFieldRules(
  raw: unknown,
  fields: readonly CategoryField[],
  columnIds: readonly string[],
): { ok: true; rules: FieldRules } | Refused {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return no("rules must be an object of field keys and their stages.");
  const sent = raw as Raw;
  if (Object.keys(sent).some((key) => !fields.some((f) => f.key === key))) return no("A rule sent is for a field that is not one of this board's.");
  for (const field of fields) {
    const rule = sent[field.key];
    if (rule === undefined || rule === null) continue;
    if (typeof rule !== "object" || Array.isArray(rule)) return no(`The rule for "${field.label}" must be an object with columns and leave.`);
    const hidden = (rule as Raw).hidden;
    if (hidden !== undefined && hidden !== null && typeof hidden !== "boolean") return no(`The hidden setting of "${field.label}" must be true or false.`);
    const leaveAll = (rule as Raw).leaveAll;
    if (leaveAll !== undefined && leaveAll !== null && typeof leaveAll !== "boolean") return no(`The leaveAll setting of "${field.label}" must be true or false.`);
    for (const list of [(rule as Raw).columns, (rule as Raw).add, (rule as Raw).leave]) {
      if (list === undefined || list === null) continue;
      if (!Array.isArray(list)) return no(`The stages of "${field.label}" must be a list.`);
      if (list.some((c) => !columnIds.includes(id(c) ?? ""))) return no(`"${field.label}" names a stage that is not one of this board's. Read the board again.`);
    }
  }
  return { ok: true, rules: storedFieldRules(sent, fields, columnIds) };
}

/** Whether a field shows on the cards of a column. */
export function showsIn(rules: FieldRules, key: string, columnId: string): boolean {
  if (rules[key]?.hidden) return false;
  const columns = rules[key]?.columns ?? [];
  return columns.length === 0 || columns.includes(columnId);
}

/** Whether a field must be answered before a card leaves a column: in every column, or in that one. */
export function heldIn(rules: FieldRules, key: string, columnId: string): boolean {
  return rules[key]?.leaveAll === true || (rules[key]?.leave ?? []).includes(columnId);
}

/** Whether a field must be answered on the cards of a column: required everywhere, or in that column. */
export function requiredIn(field: CategoryField, rules: FieldRules, columnId: string): boolean {
  return field.required || (rules[field.key]?.add ?? []).includes(columnId);
}

export const COLUMN_STATES = ["hidden", "shown", "add", "leave"] as const;
export type ColumnState = (typeof COLUMN_STATES)[number];

/**
 * Some fields' settings in one column, as sent (`{ field key: hidden, shown, add or leave }`), worked into
 * the board's fields and rules, or why not. Every other column is left as it was: a required field named
 * stops being required everywhere and is required in each column it showed in instead.
 */
export function setColumnStates(
  fields: readonly CategoryField[],
  rules: FieldRules,
  columnIds: readonly string[],
  columnId: unknown,
  states: unknown,
): { ok: true; fields: CategoryField[]; rules: FieldRules } | Refused {
  if (states === null || typeof states !== "object" || Array.isArray(states)) return no("fields must be an object of field keys and their settings.");
  const column = id(columnId);
  if (!column || !columnIds.includes(column)) return no("That stage is not one of this board's. Read the board again.");
  const sent = states as Raw;
  if (Object.keys(sent).some((key) => !fields.some((f) => f.key === key))) return no("A field sent is not one of this board's.");
  if (Object.values(sent).some((state) => !(COLUMN_STATES as readonly unknown[]).includes(state))) return no("A field's setting must be hidden, shown, add or leave.");

  const now = storedFieldRules(rules, fields, columnIds);
  // A list with this column put in or taken out, in the order of the board.
  const withColumn = (list: readonly string[] = [], here: boolean) => columnIds.filter((c) => (c === column ? here : list.includes(c)));
  const next: Record<string, unknown> = { ...now };
  for (const field of fields) {
    const state = sent[field.key];
    if (state === undefined) continue;
    const showed = columnIds.filter((c) => showsIn(now, field.key, c));
    const shows = withColumn(showed, state !== "hidden");
    next[field.key] = {
      hidden: shows.length === 0,
      // Every column is kept as none listed, so a column added later shows it too.
      columns: shows.length === columnIds.length ? [] : shows,
      add: withColumn(field.required ? showed : now[field.key]?.add, state === "add"),
      // Held in every column, it stays so only if it is held here too; otherwise the other columns are listed.
      leaveAll: now[field.key]?.leaveAll === true && state === "leave",
      leave: withColumn(now[field.key]?.leaveAll ? columnIds : now[field.key]?.leave, state === "leave"),
    };
  }
  const changed = fields.map((f) => (f.required && sent[f.key] !== undefined ? { ...f, required: false } : f));
  return { ok: true, fields: changed, rules: storedFieldRules(next, changed, columnIds) };
}

/** A board's rules for a template or a copy: each column by its place. */
export function templateRules(rules: FieldRules, columnIds: readonly string[]): TemplateRules {
  const pick = (list: unknown) => (Array.isArray(list) ? list.map((c) => columnIds.indexOf(c)).filter((at) => at >= 0) : []);
  const kept: TemplateRules = {};
  for (const [key, rule] of Object.entries(rules)) {
    const placed = ruleOf(rule, pick);
    if (placed) kept[key] = placed;
  }
  return kept;
}

/** A template's rules for the board made from it: `columnIds` is the new board's columns, in order. Read forgivingly. */
export function rulesFromTemplate(raw: unknown, fields: readonly CategoryField[], columnIds: readonly string[]): FieldRules {
  const stored = asRow(raw);
  const pick = (list: unknown) =>
    (Array.isArray(list) ? [...new Set(list)] : []).filter((at) => Number.isInteger(at) && at >= 0 && at < columnIds.length).map((at) => columnIds[at as number]);
  const rules: FieldRules = {};
  for (const field of fields) {
    const rule = ruleOf(stored[field.key], pick);
    if (rule) rules[field.key] = rule;
  }
  return rules;
}

/** Names as a sentence lists them: "A", "A" and "B", "A", "B" and "C". In quotation marks, as typed names are. */
function listed(names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  return quoted.length < 2 ? quoted.join("") : `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}

/**
 * The fields of a card in a column that match `counts`, show in that column, are not hidden by the field
 * they wait on and have no answer. A field waited on that has gone, or that leads back round, shows.
 */
function unanswered(
  fields: readonly CategoryField[],
  rules: FieldRules,
  answers: unknown,
  columnId: string,
  counts: (field: CategoryField) => boolean,
): CategoryField[] {
  const given = asRow(answers);
  const answer = (key: string) => (typeof given[key] === "number" ? String(given[key]) : typeof given[key] === "string" ? (given[key] as string).trim() : "");
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const visible = (field: CategoryField, trail: readonly string[]): boolean => {
    const other = field.showWhen ? byKey.get(field.showWhen.key) : undefined;
    if (!other || trail.includes(other.key)) return true;
    return visible(other, [...trail, field.key]) && answerShows(other, answer(other.key), field.showWhen!.values);
  };
  return fields.filter((f) => counts(f) && showsIn(rules, f.key, columnId) && visible(f, []) && !answer(f.key));
}

/**
 * Why a card can't be added to a column with these answers, or null: every field required there that shows
 * there needs one. `moving` is a card that is already on the board and is being moved in.
 */
export function addRefusal(fields: readonly CategoryField[], rules: FieldRules, answers: unknown, columnId: string, moving = false): string | null {
  const missing = unanswered(fields, rules, answers, columnId, (f) => requiredIn(f, rules, columnId));
  return missing.length ? `Fill in ${listed(missing.map((f) => f.label))} ${moving ? "to move this card here" : "to add this card"}.` : null;
}

/**
 * Why a card can't leave a column for another, or null: every field that must be answered before leaving it,
 * and that shows there, needs an answer.
 */
export function leaveRefusal(fields: readonly CategoryField[], rules: FieldRules, answers: unknown, fromColumnId: string, columnName: string): string | null {
  const missing = unanswered(fields, rules, answers, fromColumnId, (f) => heldIn(rules, f.key, fromColumnId));
  return missing.length ? `Fill in ${listed(missing.map((f) => f.label))} before moving this card out of "${columnName}".` : null;
}

/**
 * A card's answers as sent, checked as a form's are, for a card in `columnId`. A field that does not show
 * in that column keeps the answer it has: it is not asked for, checked or cleared.
 */
export function parseCardAnswers(
  fields: readonly CategoryField[],
  rules: FieldRules,
  columnId: string,
  sent: unknown,
  stored: unknown,
): { ok: true; values: Record<string, string> } | Refused {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) return parseFormAnswers(fields, sent, stored);
  // A field can be required in this column alone.
  fields = fields.map((f) => ({ ...f, required: requiredIn(f, rules, columnId) }));
  const kept = asRow(stored);
  const elsewhere = fields.filter((f) => !showsIn(rules, f.key, columnId)).map((f) => f.key);
  const raw: Raw = { ...(sent as Raw) };
  for (const key of elsewhere) raw[key] = kept[key];
  const parsed = parseFormAnswers(fields, raw, stored, {}, new Set(elsewhere));
  if (!parsed.ok) return parsed;
  // Kept even when the field it waits on would hide it: this save is not about that field.
  for (const key of elsewhere) {
    if (typeof kept[key] === "string" && kept[key]) parsed.values[key] = kept[key] as string;
    else delete parsed.values[key];
  }
  return parsed;
}

/**
 * The answers that must be the only one of their kind on the board, by field key: the ones to unique fields
 * that show in the card's column. The database checks them as it saves, so two saves at once can't both pass.
 */
export function uniqueAnswers(fields: readonly CategoryField[], rules: FieldRules, columnId: string, values: Readonly<Record<string, string>>): Record<string, string> {
  const unique: Record<string, string> = {};
  for (const field of fields) {
    // A field that doesn't show in the column keeps its answer unchecked.
    if (field.unique && values[field.key] && showsIn(rules, field.key, columnId)) unique[field.key] = values[field.key];
  }
  return unique;
}

/** What someone is told when another card already holds an answer that must be unique. */
export function takenText(fields: readonly CategoryField[], key: string, values: Readonly<Record<string, string>>): string {
  return `"${fields.find((f) => f.key === key)?.label ?? key}" must be unique, and "${values[key] ?? ""}" is already used.`;
}

// ---------------------------------------------------------------- templates and copies

/** What a template keeps of a board: its columns and labels without their ids, its fields, and their rules by column place. */
export interface BoardTemplate {
  columns: Omit<BoardColumn, "id">[];
  labels: Omit<BoardLabel, "id">[];
  fields: CategoryField[];
  rules: TemplateRules;
}

/** A board's set-up without its ids, for a template or a copy: a new board gives everything ids of its own. */
export function templateOf(
  columns: readonly BoardColumn[],
  labels: readonly BoardLabel[],
  fields: readonly CategoryField[],
  rules: FieldRules = {},
): BoardTemplate {
  return {
    columns: columns.map(({ name, colour, done, limit, limitHolds, minHours, maxHours }) => ({ name, colour, done, limit, limitHolds, minHours, maxHours })),
    labels: labels.map(({ name, colour }) => ({ name, colour })),
    fields: [...fields],
    rules: templateRules(rules, columns.map((c) => c.id)),
  };
}

/**
 * A template as stored, read forgivingly: what no longer fits today's rules is left out, and one with no
 * column that can be read starts as a new board does.
 */
export function storedTemplate(raw: { columns?: unknown; labels?: unknown; fields?: unknown; field_rules?: unknown }): BoardTemplate {
  const withoutIds = (rows: unknown) => (Array.isArray(rows) ? rows.map((row) => ({ ...asRow(row), id: undefined })) : rows);
  // The ids are dropped again by templateOf, so any will do.
  const columns = parseColumns(withoutIds(raw.columns), [], () => "new");
  const labels = parseLabels(withoutIds(raw.labels), [], () => "new");
  const fields = storedFields(raw.fields);
  const template = templateOf(columns.ok ? columns.columns : DEFAULT_COLUMNS.map((c) => ({ ...c, id: "" })), labels.ok ? labels.labels : [], fields);
  // The rules name columns by place, so they mean nothing over columns that could not be read.
  const places = template.columns.map((_, at) => String(at));
  if (columns.ok) template.rules = templateRules(rulesFromTemplate(raw.field_rules, fields, places), places);
  return template;
}
