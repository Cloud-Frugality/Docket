// Reading a Word template: unzip the .docx, split its body into sections at
// each Heading 1, and turn its placeholders into typed form fields.
//
// A placeholder is {Field_Name-Type:Option:Option}. Only the name is needed;
// it becomes the label with underscores as spaces, and its lowercase form is
// the field key. A ? straight after the name makes the field optional. With
// no type it's text. The same name used again is the same field.
//
// No imports, so the tests run this exact file. The zip reader leans on the
// platform's DecompressionStream, which Deno and Node both have.

/** The type words a placeholder may carry, and the field type each makes. */
export const PLACEHOLDER_TYPES: Record<string, string> = {
  text: "text",
  longtext: "textarea",
  number: "number",
  currency: "currency",
  date: "date",
  datecontrol: "date",
  selection: "select",
  multiselection: "multi_select",
  yesno: "boolean",
  table: "table",
};

/** Built-in names, as a template writes them, mapped to the key the app fills. */
const BUILTIN_ALIASES: Record<string, string> = {
  our_company_name: "our_registered_name",
};

export const MAX_TEMPLATE_FILE_BYTES = 20 * 1024 * 1024;

export interface DocxField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
}

export interface DocxSection {
  key: string;
  title: string;
  /** Markdown, with each placeholder as {key}. */
  body: string;
}

export interface DocxTemplate {
  sections: DocxSection[];
  /** Fields the form asks for, in the order they first appear. */
  fields: DocxField[];
  /** Built-in placeholders the document uses; the app fills these. */
  builtins: string[];
  /** Anything that stops the file being used, each saying where. */
  problems: string[];
}

// ---------------------------------------------------------------- zip

/** One file from a zip, as text; null when it isn't there. */
export async function readZipText(bytes: Uint8Array, name: string): Promise<string | null> {
  const entry = zipEntries(bytes).find((e) => e.name === name);
  if (!entry) return null;
  const data = await zipEntryBytes(bytes, entry);
  return new TextDecoder().decode(data);
}

/** The names of every file in a zip that match a pattern. */
export function zipNames(bytes: Uint8Array, pattern: RegExp): string[] {
  return zipEntries(bytes).map((e) => e.name).filter((n) => pattern.test(n));
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-directory record sits in the last 64 KB, after any comment.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("not a zip");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("broken zip directory");
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    entries.push({
      method: view.getUint16(at + 10, true),
      compressedSize: view.getUint32(at + 20, true),
      localOffset: view.getUint32(at + 42, true),
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function zipEntryBytes(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const local = entry.localOffset;
  if (view.getUint32(local, true) !== 0x04034b50) throw new Error("broken zip entry");
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method !== 8) throw new Error("unsupported zip compression");
  const stream = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------------------------------------------------------- placeholders

// The name is letters, digits and underscores, starting with a letter. What
// follows the dash is checked separately, so a mistake there can be named.
const TOKEN_RE = /\{([A-Za-z][A-Za-z0-9_]*)(\?)?(?:-([^{}]*))?\}/g;

export type ParsedPlaceholder =
  | { ok: true; key: string; label: string; type: string; required: boolean; options: string[]; builtin: boolean }
  | { ok: false; error: string };

/** One placeholder's text (without the braces' contents split yet), read. */
export function parsePlaceholder(token: string, builtins: readonly string[]): ParsedPlaceholder {
  const m = /^\{([A-Za-z][A-Za-z0-9_]*)(\?)?(?:-([^{}]*))?\}$/.exec(token);
  if (!m) return { ok: false, error: `${token} is not a placeholder: use {Field_Name} or {Field_Name-Type}.` };
  const name = m[1];
  if (name.length > 63) return { ok: false, error: `${token} has a name longer than 63 characters.` };
  let rest = m[3] ?? "";
  let optional = m[2] === "?";
  // A ? at the very end works too: {PO_Number-Number?}.
  if (rest.endsWith("?")) {
    optional = true;
    rest = rest.slice(0, -1);
  }
  const lower = name.toLowerCase();
  const key = BUILTIN_ALIASES[lower] ?? lower;
  const builtin = builtins.includes(key);
  const label = name.split("_").filter(Boolean).join(" ");
  const [typeWord = "", ...rawOptions] = m[3] === undefined ? [] : rest.split(":");
  const type = typeWord ? PLACEHOLDER_TYPES[typeWord.toLowerCase()] : "text";
  if (!type) {
    const known = ["Text", "LongText", "Number", "Currency", "Date", "Selection", "MultiSelection", "YesNo", "Table"].join(", ");
    return { ok: false, error: `${token}: "${typeWord}" is not a field type. Use one of ${known}.` };
  }
  const options = [...new Set(rawOptions.map((o) => o.split("_").filter(Boolean).join(" ").trim()).filter(Boolean))];
  if ((type === "select" || type === "multi_select") && options.length === 0) {
    return { ok: false, error: `${token} needs its options, such as {${name}-${typeWord}:First_Option:Second_Option}.` };
  }
  if (type !== "select" && type !== "multi_select" && options.length > 0) {
    return { ok: false, error: `${token}: only Selection and MultiSelection take options.` };
  }
  return { ok: true, key, label, type, required: !optional, options, builtin };
}

// ---------------------------------------------------------------- the document

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** A paragraph's text, its runs joined, so a placeholder Word split still reads whole. */
function paragraphText(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) {
    if (m[0] === "<w:tab/>") out += " ";
    else if (m[0] === "<w:br/>") out += "\n";
    else out += decodeXml(m[1]);
  }
  return out;
}

/** 1 to 6 for a heading paragraph, 0 otherwise. A Title counts as level 1. */
function headingLevel(xml: string): number {
  const style = /<w:pStyle w:val="([^"]+)"/.exec(xml)?.[1] ?? "";
  if (/^title$/i.test(style)) return 1;
  const m = /^heading\s?(\d)$/i.exec(style);
  return m ? Number(m[1]) : 0;
}

function tableMarkdown(xml: string): string {
  const rows = [...xml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((r) =>
    [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) =>
      [...c[0].matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => paragraphText(p[0])).join(" ").replace(/\|/g, "\\|").trim()
    )
  );
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

/** "Scope of Work" reads as scope_of_work; repeats get a number. */
function sectionKey(title: string, taken: Set<string>): string {
  const base = (title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "section").replace(/^(\d)/, "s_$1").slice(0, 55);
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  taken.add(key);
  return key;
}

/**
 * A Word file's body as template sections and fields. `extraXml` is the
 * headers and footers: their placeholders become fields too, though they
 * hold no section.
 */
export function readDocxTemplate(documentXml: string, extraXml: readonly string[], builtins: readonly string[]): DocxTemplate {
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(documentXml)?.[1] ?? "";
  const problems: string[] = [];
  const fields: DocxField[] = [];
  const used: string[] = [];
  const seen = new Map<string, { token: string; typed: boolean; field: DocxField }>();
  const definition = (f: DocxField) => JSON.stringify([f.type, f.options, f.required]);

  // Every placeholder in a run of text becomes {key}, its field noted.
  const fill = (text: string, where: string) =>
    text.replace(TOKEN_RE, (token) => {
      const parsed = parsePlaceholder(token, builtins);
      if (!parsed.ok) {
        problems.push(`${where}: ${parsed.error}`);
        return token;
      }
      if (parsed.builtin) {
        if (!used.includes(parsed.key)) used.push(parsed.key);
        return `{${parsed.key}}`;
      }
      const field = { key: parsed.key, label: parsed.label, type: parsed.type, required: parsed.required, options: parsed.options };
      // Only a placeholder with a type defines its field; a bare repeat just uses it.
      const typed = token.includes("-");
      const before = seen.get(parsed.key);
      if (!before) {
        seen.set(parsed.key, { token, typed, field });
        fields.push(field);
      } else if (typed && !before.typed) {
        Object.assign(before.field, field);
        seen.set(parsed.key, { token, typed, field: before.field });
      } else if (typed && definition(field) !== definition(before.field)) {
        problems.push(`${where}: ${token} and ${before.token} define the same field differently. Make them match.`);
      }
      return `{${parsed.key}}`;
    });

  const sections: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } | null = null;
  const blocks = body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g);
  for (const m of blocks) {
    const xml = m[0];
    const where = current ? `In "${current.title}"` : "At the start";
    if (xml.startsWith("<w:tbl")) {
      current ??= { title: "Opening", lines: [] };
      current.lines.push(fill(tableMarkdown(xml), where), "");
      continue;
    }
    const text = paragraphText(xml).trim();
    const level = headingLevel(xml);
    if (level === 1 && text) {
      current = { title: fill(text, `In the heading "${text}"`), lines: [] };
      sections.push(current);
      continue;
    }
    if (!text) continue;
    if (!current) {
      current = { title: "Opening", lines: [] };
      sections.push(current);
    }
    const filled = fill(text, where);
    if (level > 1) current.lines.push(`${"#".repeat(Math.min(level, 6))} ${filled}`, "");
    else if (/<w:numPr>/.test(xml)) current.lines.push(`- ${filled}`);
    else current.lines.push(filled, "");
  }
  for (const xml of extraXml) {
    for (const p of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) fill(paragraphText(p[0]), "In a header or footer");
  }

  const taken = new Set<string>();
  const out = sections.map((s) => ({ key: sectionKey(s.title, taken), title: s.title.slice(0, 200), body: s.lines.join("\n").trim() }));
  if (out.length === 0) problems.push("The document has no text.");
  return { sections: out, fields, builtins: used, problems: [...new Set(problems)] };
}

interface SectionSettings {
  key: string;
  edit_mode: string;
  default_included: boolean;
  include_if: unknown;
}
interface FieldExtras {
  key: string;
  type: string;
  default_value: string;
  help_text: string;
  config: Record<string, unknown>;
}

/**
 * A read file as the template's body and fields. The file decides the text,
 * the fields and their type, label, options and whether they're required; what
 * only the app sets (a section's edit mode, a field's help, default and table
 * columns) carries over from the current template by key.
 */
export function templateFromDocx(read: DocxTemplate, currentSections: readonly SectionSettings[], currentFields: readonly FieldExtras[]) {
  const sections = read.sections.map((s) => {
    const before = currentSections.find((c) => c.key === s.key);
    return {
      key: s.key,
      title: s.title,
      body: s.body,
      edit_mode: before?.edit_mode ?? "open",
      default_included: before?.default_included ?? true,
      include_if: before?.include_if ?? null,
    };
  });
  const fields = read.fields.map((f, i) => {
    const before = currentFields.find((c) => c.key === f.key);
    return {
      key: f.key,
      label: f.label,
      type: f.type,
      required: f.required,
      options: f.options,
      default_value: before?.default_value ?? "",
      help_text: before?.help_text ?? "",
      // Columns only carry over to a field that is still a table.
      config: f.type === "table" && before?.type === "table" ? before.config : {},
      sort_order: i,
      is_orphaned: false,
    };
  });
  return { sections, fields };
}

/** The whole file: unzipped, its body and headers read. */
export async function readDocxFile(bytes: Uint8Array, builtins: readonly string[]): Promise<DocxTemplate> {
  let documentXml: string | null;
  try {
    documentXml = await readZipText(bytes, "word/document.xml");
  } catch {
    documentXml = null;
  }
  if (!documentXml) return { sections: [], fields: [], builtins: [], problems: ["That file is not a Word document (.docx)."] };
  const extras: string[] = [];
  for (const name of zipNames(bytes, /^word\/(header|footer)\d*\.xml$/)) {
    const xml = await readZipText(bytes, name);
    if (xml) extras.push(xml);
  }
  return readDocxTemplate(documentXml, extras, builtins);
}
