// The readers every upload check uses: bytes, zip parts, text in its encoding, XML tags, addresses and email parts.

import type { Finding } from "./file-inspection.ts";

// ---------------------------------------------------------------- bytes

export const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
export const utf16 = (text: string) => Uint8Array.from([...text].flatMap((c) => [c.charCodeAt(0), 0]));

export function matchesAt(hay: Uint8Array, needle: Uint8Array, at: number): boolean {
  if (at < 0 || at + needle.length > hay.length) return false;
  for (let i = 0; i < needle.length; i++) if (hay[at + i] !== needle[i]) return false;
  return true;
}

/** Where `needle` first is at or after `from`, before `end`; -1 when it isn't. */
export function find(hay: Uint8Array, needle: Uint8Array, from = 0, end = hay.length): number {
  // The built-in search finds the first byte quickly; the rest is checked by hand. It looks no further than
  // `end`, or a short search repeated through a file would read to its end every time.
  const room = end < hay.length ? hay.subarray(0, end) : hay;
  for (let at = room.indexOf(needle[0], from); at >= 0 && at + needle.length <= end; at = room.indexOf(needle[0], at + 1)) {
    if (matchesAt(hay, needle, at)) return at;
  }
  return -1;
}

export const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
export const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
export const u32 = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

/** Unpacks compressed bytes, up to a limit. Null when nothing could be read, or with `whole` when the data breaks off or is damaged. */
export async function inflate(data: Uint8Array, format: "deflate" | "deflate-raw", limit: number, whole = false): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    if (total >= limit) await reader.cancel();
  } catch {
    // Bytes after the end of the data make it throw; what came out before still counts, unless it all has to.
    if (whole) return null;
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

// ---------------------------------------------------------------- zip (Office, OpenDocument)

interface ZipEntry {
  name: string;
  method: number;
  /** Bit 0 set: locked with a password. */
  flags: number;
  size: number;
  offset: number;
}

export const PK_FILE = Uint8Array.from([0x50, 0x4b, 0x03, 0x04]);
const PK_ENTRY = Uint8Array.from([0x50, 0x4b, 0x01, 0x02]);
const PK_END = Uint8Array.from([0x50, 0x4b, 0x05, 0x06]);

/** The files a zip lists, read from its directory. Null when it can't be read. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] | null {
  if (!matchesAt(bytes, PK_FILE, 0)) return null;
  // The directory's own record is at the very end, before an optional comment.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 66000); at--) {
    if (matchesAt(bytes, PK_END, at)) {
      end = at;
      break;
    }
  }
  if (end < 0) return null;
  const count = u16(bytes, end + 10);
  let at = u32(bytes, end + 16);
  // The larger zip format is not something an office document needs.
  if (count === 0xffff || at === 0xffffffff) return null;
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (!matchesAt(bytes, PK_ENTRY, at)) return null;
    const nameLength = u16(bytes, at + 28);
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: u16(bytes, at + 10),
      flags: u16(bytes, at + 8),
      size: u32(bytes, at + 20),
      offset: u32(bytes, at + 42),
    });
    at += 46 + nameLength + u16(bytes, at + 30) + u16(bytes, at + 32);
  }
  return entries;
}

/** One file out of a zip, up to `limit` bytes of it, and whether that cut it short. Null when it can't be read. Anything stopped at `limit` counts as cut. */
export async function zipBytes(bytes: Uint8Array, entry: ZipEntry, limit: number): Promise<{ data: Uint8Array; cut: boolean } | null> {
  if (!matchesAt(bytes, PK_FILE, entry.offset)) return null;
  const start = entry.offset + 30 + u16(bytes, entry.offset + 26) + u16(bytes, entry.offset + 28);
  const data = bytes.subarray(start, start + entry.size);
  if (entry.method === 0) return { data: data.subarray(0, limit), cut: data.length > limit };
  if (entry.method !== 8) return null;
  const out = await inflate(data, "deflate-raw", limit);
  return out ? { data: out, cut: out.length >= limit } : null;
}

/**
 * Bytes as the text they are: two-byte text is read as two-byte text, so a
 * part written that way is checked like any other. Anything else is a byte a character.
 */
export function textOf(bytes: Uint8Array): string {
  const little = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0x3c && bytes[1] === 0);
  const big = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 0x3c);
  return little || big ? new TextDecoder(little ? "utf-16le" : "utf-16be").decode(bytes) : latin1(bytes);
}

/**
 * How a part's bytes are read as text: two-byte text by its mark or its first "<", anything else a byte a
 * character. Null for four-byte text, which isn't read here.
 */
function encodingOf(b: Uint8Array): "utf-16le" | "utf-16be" | "latin1" | null {
  if ((b[0] === 0 && b[1] === 0) || (b[0] === 0xff && b[1] === 0xfe && b[2] === 0 && b[3] === 0) || (b[0] === 0x3c && b[1] === 0 && b[2] === 0 && b[3] === 0)) {
    return null;
  }
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0x3c && b[1] === 0)) return "utf-16le";
  if ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0 && b[1] === 0x3c)) return "utf-16be";
  return "latin1";
}

// The encodings read a byte at a time, where every character a check looks for is the same byte as in plain
// ASCII, and the ones two-byte text may say it is in. Text that says it is in anything else can't be read here.
const NARROW_CHARSET = /^(?:utf-?8|us-ascii|ascii|iso[-_]?8859-\d{1,2}|latin-?1|windows-12\d\d|cp-?12\d\d|x-cp12\d\d|shift[-_]jis|sjis|x-sjis|windows-31j|cp932|euc-jp|euc-kr|ks_c_5601-1987|gb2312|gbk|gb18030|big5|big5-hkscs|koi8-[ru]|tis-620|windows-874)$/i;
const WIDE_CHARSET = /^(?:utf-?16(?:le|be)?|unicode|ucs-2)$/i;

/**
 * Whether text read one way says it is in an encoding it can be read that way in: XML by its declaration (and
 * it has to start like XML), a web page or an MHT by every charset it names.
 */
function soundText(text: string, wide: boolean, xml: boolean): boolean {
  const ok = (name: string) => (wide ? WIDE_CHARSET : NARROW_CHARSET).test(name.trim());
  if (xml) {
    const start = text.replace(/^(?:\ufeff|\u00ef\u00bb\u00bf)/, "").trimStart();
    if (start !== "" && !start.startsWith("<")) return false;
    const declared = /^<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']*)["']/i.exec(start.slice(0, 1024))?.[1];
    return declared === undefined || ok(declared);
  }
  for (const m of text.matchAll(/charset\s*=\s*["']?([^\s"';>]{1,64})/gi)) if (!ok(m[1])) return false;
  return true;
}

/**
 * Bytes as the text they are, two-byte text included. Null when that can't be done with confidence: four-byte
 * text, zero bytes in one-byte text, or an encoding named that isn't the one it was read in.
 */
export function decodedText(bytes: Uint8Array, xml: boolean): string | null {
  const encoding = encodingOf(bytes);
  if (!encoding || (encoding === "latin1" && bytes.includes(0))) return null;
  const text = new TextDecoder(encoding).decode(bytes);
  return soundText(text, encoding !== "latin1", xml) ? text : null;
}

/** XML with its character references read as the characters they stand for, so nothing is spelt around a check. */
export function xmlPlain(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  // Any number of digits: XML takes &#00000104; as h.
  return text.replace(/&#x([0-9a-f]+);|&#(\d+);|&(amp|lt|gt|quot|apos);/gi, (whole, hex, dec, name) => {
    if (name) return named[name.toLowerCase()];
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

// The named references a web page may spell an address's characters with. Others are left as they are.
const HTML_NAMED: Record<string, string> = {
  tab: "\t", newline: "\n", nbsp: "\u00a0", excl: "!", quot: '"', num: "#", dollar: "$", percnt: "%", amp: "&", apos: "'",
  lpar: "(", rpar: ")", ast: "*", midast: "*", plus: "+", comma: ",", period: ".", sol: "/", colon: ":", semi: ";", lt: "<",
  equals: "=", gt: ">", quest: "?", commat: "@", lsqb: "[", lbrack: "[", bsol: "\\", rsqb: "]", rbrack: "]", hat: "^",
  lowbar: "_", underbar: "_", grave: "`", diacriticalgrave: "`", lcub: "{", lbrace: "{", verbar: "|", vert: "|",
  verticalline: "|", rcub: "}", rbrace: "}",
};

/** A web page's text with its references read as a browser reads them: with or without the ";", and by name. */
export function htmlPlain(text: string): string {
  return text.replace(/&#x([0-9a-f]+);?|&#(\d+);?|&([a-z]+);?/gi, (whole, hex, dec, name) => {
    if (name !== undefined) return HTML_NAMED[name.toLowerCase()] ?? whole;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
  });
}

// What runs when double-clicked, wherever it is inside a document: most of Outlook's own blocked list.
// The two-letter vb and ws are left out, as they turn up by chance in a packaged object's bytes.
const PROGRAM_ENDINGS =
  "exe|dll|scr|com|pif|bat|cmd|ps1|ps1xml|ps2|psc1|psc2|psm1|vbs|vbe|js|jse|wsc|wsf|wsh|sct|hta|jar|msi|msp|mst|msc|lnk|cpl|reg|" +
  "inf|ins|isp|chm|hlp|scf|shb|shs|url|xll|gadget|application|appref-ms|settingcontent-ms|appx|appxbundle|msix|msixbundle";
export const PROGRAM = new RegExp(`\\.(${PROGRAM_ENDINGS})$`, "i");

// A program's name as a packaged object keeps it: one-byte characters, then a zero. Windows drops
// full stops and spaces from the end of a name, so a few may come between the ending and the zero.
const PACKED_PROGRAM = new RegExp(`\\.(${PROGRAM_ENDINGS})[. ]{0,16}\\0`, "i");
/** Whether a packaged object's bytes name a program. Read a piece at a time, so a large one is never one long string. */
export function namesProgram(data: Uint8Array): boolean {
  const PIECE = 4 * 1024 * 1024;
  // Each piece starts a little before the last ended, so a name across the join is still seen.
  for (let at = 0; at < data.length; at += PIECE - 64) {
    if (PACKED_PROGRAM.test(latin1(data.subarray(at, at + PIECE)))) return true;
  }
  return false;
}
// Windows drops dots and spaces from the end of a name, so they don't hide what it ends in.
export const isProgramName = (name: string) => PROGRAM.test(name.trim().replace(/[. ]+$/, ""));

// A name's prefix, of any length and in any letters, as XML allows: anything up to its colon that can't end a name.
export const PREFIX = `(?:[^\\s<>/=:"'!?]+:)?`;
const MAX_TAG = 8 * 1024;

/** Where the tag opened at `at` ends: its first ">" outside quotes, as a parser takes it. -1 when it doesn't close soon enough. */
function tagEnd(text: string, at: number): number {
  let quote = "";
  for (let i = at + 1; i < Math.min(text.length, at + MAX_TAG); i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ">") {
      return i;
    } else if (c === "<") {
      return -1;
    }
  }
  return -1;
}

const ATTRIBUTE = /\s+([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;

/** A tag's attributes, each name with any prefix kept. Null when they can't all be read, quotes closed. */
function tagAttributes(tag: string): { name: string; value: string }[] | null {
  const element = /^<[^\s/>]+/.exec(tag);
  if (!element) return null;
  const list: { name: string; value: string }[] = [];
  let at = element[0].length;
  for (;;) {
    ATTRIBUTE.lastIndex = at;
    const m = ATTRIBUTE.exec(tag);
    if (!m) break;
    list.push({ name: m[1], value: m[2] ?? m[3] });
    at = ATTRIBUTE.lastIndex;
  }
  return /^\s*\/?>$/.test(tag.slice(at)) ? list : null;
}

const TAG_STARTS = new Map<string, RegExp>();

/**
 * Every tag of this name, with any prefix and in any case, found by hand: a pattern reading from each start to
 * the next ">" took minutes on a crafted file with no ">" in it. Each runs to its real end, a ">" inside quotes
 * included, with where that is. Null when one never closes, runs on longer than any real one, or has attributes
 * that can't all be read, so the file is refused as unreadable rather than read in part.
 */
export function tagsNamed(text: string, local: string): { tag: string; end: number }[] | null {
  let start = TAG_STARTS.get(local);
  if (!start) TAG_STARTS.set(local, (start = new RegExp(`<${PREFIX}${local}(?=[\\s/>])`, "iy")));
  const tags: { tag: string; end: number }[] = [];
  for (let at = text.indexOf("<"); at >= 0; at = text.indexOf("<", at + 1)) {
    start.lastIndex = at;
    if (!start.test(text)) continue;
    const end = tagEnd(text, at);
    if (end < 0) return null;
    const tag = text.slice(at, end + 1);
    if (!tagAttributes(tag)) return null;
    tags.push({ tag, end: end + 1 });
    at = end;
  }
  return tags;
}

/**
 * Every Relationship tag in a .rels part. Null when one can't be read whole, or when the part declares
 * entities of its own, which could spell a value any way at all.
 */
export function relationshipTags(text: string): string[] | null {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(text)) return null;
  return tagsNamed(text, "Relationship")?.map((t) => t.tag) ?? null;
}

// What a relationship may not bring in from somewhere else: a linked object, a frame, a sub-document or the template.
const FETCHED_KIND = /(oleObject|frame|subDocument|attachedTemplate)["']/i;
// Somewhere else: over a network, or through a handler that fetches for it. A file: address is only
// somewhere else when it is not a drive on this computer (file:///C:/...), however many slashes it is written with.
const ELSEWHERE = /^(https?:|ftp:|\\\\|\/\/|file:(?!\/{0,3}(?:localhost\/)?[a-z][:|][\\/])|mhtml:|ms-[a-z-]+:|x-usc:)/i;
// Another computer's files (\\\\server\\share, however it is written). Windows signs in to one it is asked to open, so
// nothing in a document may point there but a link the reader clicks: a picture linked this way is fetched as
// the document is drawn, and hands over the reader's sign-in.
const OTHER_COMPUTER = /^(\\\\|\/\/|file:(?!\/{0,3}(?:localhost\/)?[a-z][:|][\\/]))/i;
/** An address as it will be read: spaces and control characters in it are dropped before it is used. */
// eslint-disable-next-line no-control-regex
export const isElsewhere = (target: string) => ELSEWHERE.test(target.replace(/[\u0000-\u0020]/g, ""));
// eslint-disable-next-line no-control-regex
export const isOtherComputer = (target: string) => OTHER_COMPUTER.test(target.replace(/[\u0000-\u0020]/g, "").replaceAll("%5c", "\\").replaceAll("%5C", "\\"));
// The most of one document's relationship files, and of its embedded objects, that is unpacked to be read.
// One with more than this can't be checked, so it is refused rather than passed half read.
export const MAX_RELS_READ = 32 * 1024 * 1024;
export const MAX_OBJECTS_READ = 64 * 1024 * 1024;
export const MAX_OBJECT_READ = 32 * 1024 * 1024;
export const MAX_TYPES_READ = 8 * 1024 * 1024;
// An object inside an object, a message attached to a message: this deep is read, and no deeper.
export const MAX_NESTING = 3;

/** Every value a tag gives an attribute of this name, with any prefix and in any case. */
export function attributeValues(tag: string, name: string): string[] {
  return (tagAttributes(tag) ?? [])
    .filter((a) => a.name.slice(a.name.lastIndexOf(":") + 1).toLowerCase() === name.toLowerCase())
    .map((a) => xmlPlain(a.value));
}

/** What one relationship brings in that it should not. */
export function relationshipFindings(relationship: string): Finding[] {
  const found: Finding[] = [];
  const plain = xmlPlain(relationship);
  // Every Target and Type in the tag is read, so one Office reads can't hide behind one it ignores.
  const types = attributeValues(relationship, "Type");
  const link = types.length > 0 && types.every((type) => /\/hyperlink$/i.test(type.trim()));
  const external = attributeValues(relationship, "TargetMode").some((mode) => /^\s*External/i.test(mode));
  for (const address of attributeValues(relationship, "Target")) {
    if (FETCHED_KIND.test(plain) && isElsewhere(address)) found.push("template");
    // Only one kept outside the document: a part inside it is named with a single slash. A link to click fetches nothing.
    if (external && !link && isOtherComputer(address)) found.push("template");
  }
  if (/macrosheet["']/i.test(plain)) found.push("macros");
  return found;
}

/** Where a link inside a package leads, as the name of a part in lower case: from `folder`, unless it starts at the top. */
export function partName(folder: string, target: string): string {
  let path = target.replaceAll("\\", "/");
  try {
    path = decodeURIComponent(path);
  } catch {
    // A stray % is read as it is.
  }
  const pieces: string[] = [];
  for (const piece of (path.startsWith("/") ? path : folder + path).split("/")) {
    if (piece === "..") pieces.pop();
    else if (piece !== "" && piece !== ".") pieces.push(piece);
  }
  return pieces.join("/").toLowerCase();
}

// The longest an OpenDocument tag may run on, and the most of its text that is read.
const MAX_OPEN_TAG = 1024 * 1024;
export const MAX_TEXT_READ = 256 * 1024 * 1024;

/**
 * A zip part's text a piece at a time, so a large spreadsheet is never held whole, read in the encoding it is
 * in (two-byte text too). Each piece stops before its last "<", so a tag is never cut in two. False when it
 * can't be read, is in an encoding it can't be read in, declares entities of its own, or runs past what is left to read.
 */
export async function zipPieces(bytes: Uint8Array, entry: ZipEntry, budget: { left: number }, use: (piece: string) => void): Promise<boolean> {
  if (!matchesAt(bytes, PK_FILE, entry.offset) || (entry.method !== 0 && entry.method !== 8)) return false;
  const start = entry.offset + 30 + u16(bytes, entry.offset + 26) + u16(bytes, entry.offset + 28);
  const stored = new Blob([bytes.subarray(start, start + entry.size) as BlobPart]).stream();
  const reader = (entry.method === 8 ? stored.pipeThrough(new DecompressionStream("deflate-raw")) : stored).getReader();
  let decoder: TextDecoder | undefined;
  let wide = false;
  let opening = "";
  let carry = "";
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      budget.left -= next.value.length;
      if (!decoder) {
        const encoding = encodingOf(next.value);
        decoder = encoding ? new TextDecoder(encoding) : undefined;
        wide = encoding !== "latin1";
      }
      // A zero in one-byte text means it is in an encoding it doesn't say.
      const unread = !decoder || (!wide && next.value.includes(0));
      const decoded = decoder && !unread ? decoder.decode(next.value, { stream: true }) : "";
      if (opening.length < 1024) opening += decoded.slice(0, 1024 - opening.length);
      const text = carry + decoded;
      const cut = Math.max(0, text.lastIndexOf("<"));
      const piece = text.slice(0, cut);
      carry = text.slice(cut);
      if (unread || budget.left < 0 || carry.length > MAX_OPEN_TAG || /<!ENTITY/i.test(piece)) {
        await reader.cancel();
        return false;
      }
      use(piece);
    }
    carry += decoder?.decode() ?? "";
  } catch {
    return false;
  }
  if (/<!ENTITY/i.test(carry) || !soundText(opening, wide, true)) return false;
  use(carry);
  return true;
}

/** A style's escapes (\5c, \/) read as the characters they stand for. */
export const cssPlain = (text: string) =>
  text.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, hex: string | undefined, char: string | undefined) => {
    if (hex === undefined) return char ?? "";
    const code = Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
  });

// ---------------------------------------------------------------- email

/** A header value's encoded words (=?utf-8?B?...?=) read as the text they stand for. */
function encodedWords(value: string): string {
  return value
    // Words that follow each other are one piece of text.
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?[^?\s]+\?([bq])\?([^?]*)\?=/gi, (whole, kind: string, body: string) => {
      try {
        return kind.toLowerCase() === "b"
          ? atob(body)
          : body.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
      } catch {
        return whole;
      }
    });
}

/**
 * The names an email gives its parts and attachments, as a mail program would
 * show them: read from the Content-Type and Content-Disposition headers only
 * (never the message's own text), with a name split over several parameters
 * put together and its encodings undone.
 */
export function emailPartNames(message: string): string[] {
  const names: string[] = [];
  for (const header of message.match(/^content-(?:type|disposition):.*(?:\r?\n[ \t].*)*/gim) ?? []) {
    const flat = header.replace(/\r?\n[ \t]+/g, " ");
    // Each name as its pieces: name, name*, and name*0, name*1 and so on.
    const pieces = new Map<string, string[]>();
    for (const m of flat.matchAll(/;\s*((?:file)?name)(?:\*(\d{1,3}))?(\*)?\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/gi)) {
      let piece = m[4] !== undefined ? m[4].replace(/\\(.)/g, "$1") : (m[5] ?? "");
      if (m[3]) {
        // Written as charset'language'text, with % for the characters it can't hold.
        if (m[2] === undefined || Number(m[2]) === 0) piece = piece.replace(/^[^']*'[^']*'/, "");
        piece = piece.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
      }
      const key = `${m[1].toLowerCase()}${m[2] !== undefined ? "#" : m[3] ? "*" : ""}`;
      const list = pieces.get(key) ?? [];
      list[Number(m[2] ?? 0)] = piece;
      pieces.set(key, list);
    }
    for (const list of pieces.values()) names.push(encodedWords(list.join("")));
  }
  return names;
}

// The most pieces one email is cut into, and the most of an attached message that is unpacked to be read.
const MAX_MAIL_BOUNDARIES = 100;
const MAX_MAIL_PARTS = 5000;

/** An email's parts, each as its headers and what follows them. Null when it has too many to read. */
export function mailParts(message: string): { head: string; body: string }[] | null {
  const boundaries = [...new Set([...message.matchAll(/\bboundary\s*=\s*(?:"([^"\r\n]{1,200})"|([^\s;"]{1,200}))/gi)].map((m) => m[1] ?? m[2]))];
  if (boundaries.length > MAX_MAIL_BOUNDARIES) return null;
  // Every line that divides one part from the next, wherever it is nested.
  const cuts: [number, number][] = [];
  for (const boundary of boundaries) {
    const mark = `--${boundary}`;
    for (let at = message.indexOf(mark); at >= 0; at = message.indexOf(mark, at + 1)) {
      if (at > 0 && message[at - 1] !== "\n") continue;
      const end = message.indexOf("\n", at);
      cuts.push([at, end < 0 ? message.length : end + 1]);
      if (cuts.length > MAX_MAIL_PARTS) return null;
    }
  }
  cuts.sort((a, b) => a[0] - b[0]);
  const parts: { head: string; body: string }[] = [];
  let from = 0;
  for (const [start, end] of [...cuts, [message.length, message.length]]) {
    if (start > from) {
      const piece = message.slice(from, start);
      const gap = /\r?\n\r?\n/.exec(piece);
      parts.push(gap ? { head: piece.slice(0, gap.index), body: piece.slice(gap.index + gap[0].length) } : { head: piece, body: "" });
    }
    from = Math.max(from, end);
  }
  return parts;
}

/** A part's text turned back into its bytes. Null when it can't be. */
export function mailBytes(body: string, encoding: string): Uint8Array | null {
  try {
    if (encoding === "base64") {
      const packed = body.replace(/[^A-Za-z0-9+/]/g, "");
      return Uint8Array.from(atob(packed.length % 4 === 1 ? packed.slice(0, -1) : packed), (c) => c.charCodeAt(0));
    }
    const plain = body.replace(/=\r?\n/g, "").replace(/=([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    return Uint8Array.from(plain, (c) => c.charCodeAt(0) & 0xff);
  } catch {
    return null;
  }
}

// A file written into a message's text, as uuencode and yEnc do, which some mail programs still show as an attachment.
const TEXT_ATTACHMENT = /^(?:begin(?:-base64)? [0-7]{3,4} |=ybegin .*?\bname=)(.*)$/gim;

/** Whether Outlook's winmail.dat carries a program, by an attachment's title or the long name in its properties. */
function tnefNamesProgram(data: Uint8Array): boolean {
  if (data.length < 6 || u32(data, 0) !== 0x223e9f78) return false;
  for (let at = 6; at + 9 <= data.length; at += 11 + u32(data, at + 5)) {
    const id = u32(data, at + 1);
    const value = data.subarray(at + 9, at + 9 + u32(data, at + 5));
    if (id === 0x00018010 && isProgramName(latin1(value).split("\0")[0])) return true;
    // The properties hold the long name in one-byte or two-byte text, ending in a zero.
    if (id === 0x00069005 && (namesProgram(value) || PACKED_PROGRAM.test(new TextDecoder("utf-16le").decode(value)))) return true;
  }
  return false;
}

/** What a part carries that no header names: files written into its text, and the ones in Outlook's winmail.dat. */
export function unnamedAttachments(head: string, body: string, encoding: string | undefined): Finding[] {
  const tnef = /^content-type:\s*application\/(?:vnd\.)?ms-tnef/im.test(head) || emailPartNames(head).some((name) => /^winmail\.dat$/i.test(name.trim()));
  const text = !/^content-type:/im.test(head) || /^content-type:\s*text\//im.test(head);
  if (!tnef && !text) return [];
  const bytes = encoding ? mailBytes(body, encoding) : Uint8Array.from(body, (c) => c.charCodeAt(0));
  if (!bytes) return ["unreadable"];
  if (tnef) return tnefNamesProgram(bytes) ? ["program"] : [];
  const plain = latin1(bytes);
  // BinHex keeps a file's name inside what it encodes, which isn't undone here.
  if (/^\(This file must be converted with BinHex/im.test(plain)) return ["unreadable"];
  return [...plain.matchAll(TEXT_ATTACHMENT)].some((m) => isProgramName(m[1])) ? ["program"] : [];
}
