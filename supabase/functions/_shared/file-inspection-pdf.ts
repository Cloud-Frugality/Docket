// Whether a PDF runs scripts, launches programs or carries other files.

import type { Finding } from "./file-inspection.ts";
import { ascii, find, inflate, latin1, matchesAt } from "./file-inspection-reading.ts";

export const PDF_START = ascii("%PDF-");
const STREAM = ascii("stream");
const END_STREAM = ascii("endstream");
// The most one PDF's packed objects may unpack to, all told.
const PDF_UNPACK_LIMIT = 64 * 1024 * 1024;

const PDF_NAME_END = new Set([0, 9, 10, 12, 13, 32, 37, 40, 41, 47, 60, 62, 91, 93, 123, 125]);

const DICT_START = ascii("<<");

/** The names (/Like /This) between two points, with #xx escapes read as the characters they stand for. */
function plainNames(bytes: Uint8Array, from: number, end: number, into: Set<string>): void {
  // Searched only up to `end`, as this runs between every pair of strings.
  const room = bytes.subarray(0, end);
  for (let at = room.indexOf(0x2f, from); at >= 0; at = room.indexOf(0x2f, at + 1)) {
    let name = "";
    for (let i = at + 1; i < end && name.length < 16 && !PDF_NAME_END.has(bytes[i]); i++) {
      if (bytes[i] === 0x23 && i + 2 < end) {
        const code = Number.parseInt(String.fromCharCode(bytes[i + 1], bytes[i + 2]), 16);
        if (!Number.isNaN(code)) {
          name += String.fromCharCode(code);
          i += 2;
          continue;
        }
      }
      name += String.fromCharCode(bytes[i]);
    }
    into.add(name);
  }
}

/**
 * The names between two points, leaving out text in brackets: that is a string, so a link to
 * ".../JavaScript/..." or a title "HTML/CSS/JS" is not read as names. A "string" that never closes, or that
 * holds a dictionary or an object, is read as names after all, so brackets can't hide an object that a reader
 * goes straight to by its offset.
 */
function pdfNames(bytes: Uint8Array, from: number, end: number, into: Set<string>): void {
  let comment = false;
  let at = from;
  for (let i = from; i < end; i++) {
    const b = bytes[i];
    // A "(" in a comment starts no string.
    if (b === 0x25) comment = true;
    else if (b === 10 || b === 13) comment = false;
    // A bracket inside a name ends the name, so it opens a string here too.
    if (b !== 0x28 || comment) continue;
    const close = pdfStringEnd(bytes, i, end);
    if (close < 0) break;
    // One holding a dictionary or object is read whole later, never searched for strings again, so each
    // byte is looked at a few times at most.
    if (find(bytes, DICT_START, i, close) < 0 && !holdsObjects(bytes, i, close)) {
      plainNames(bytes, at, i, into);
      at = close + 1;
    }
    i = close;
  }
  plainNames(bytes, at, end, into);
}

/** Where the string opened at `open` closes, counting nested brackets and backslash escapes; -1 when it doesn't close before `end`. */
function pdfStringEnd(bytes: Uint8Array, open: number, end: number): number {
  let depth = 0;
  for (let i = open; i < end; i++) {
    if (bytes[i] === 0x5c) {
      i++;
    } else if (bytes[i] === 0x28) {
      depth++;
    } else if (bytes[i] === 0x29 && --depth === 0) {
      return i;
    }
  }
  return -1;
}

const PDF_SPACE = new Set([0, 9, 10, 12, 13, 32]);
const OBJ = ascii("obj");

/** Whether the word "stream" at `stream` follows a dictionary's end, as a real stream's does. One in a comment or a string does not. */
function afterDictionary(bytes: Uint8Array, stream: number): boolean {
  let i = stream - 1;
  while (i >= 0 && PDF_SPACE.has(bytes[i])) i--;
  return i >= 1 && bytes[i] === 0x3e && bytes[i - 1] === 0x3e;
}

/** Where the dictionary that ends just before `stream` starts, matching each >> to its <<; `from` when it can't be found. */
function dictionaryStart(bytes: Uint8Array, from: number, stream: number): number {
  let depth = 0;
  for (let i = stream - 1; i > from; i--) {
    if (bytes[i] === 0x3e && bytes[i - 1] === 0x3e) {
      depth++;
      i--;
    } else if (bytes[i] === 0x3c && bytes[i - 1] === 0x3c) {
      depth--;
      i--;
      if (depth === 0) return i;
    }
  }
  return from;
}

/**
 * Whether what passes for a stream's bytes holds whole objects ("12 0 obj", "endobj"): then it is not image
 * data, and is read. A reader takes any run of spaces, line breaks and comments between "0" and "obj".
 */
function holdsObjects(bytes: Uint8Array, start: number, stop: number): boolean {
  for (let at = find(bytes, OBJ, start, stop); at >= 0; at = find(bytes, OBJ, at + 1, stop)) {
    if (at >= 3 && bytes[at - 3] === 0x65 && bytes[at - 2] === 0x6e && bytes[at - 1] === 0x64) return true;
    let i = at - 1;
    let lineBreak = false;
    while (i >= start && PDF_SPACE.has(bytes[i])) {
      if (bytes[i] === 10 || bytes[i] === 13) lineBreak = true;
      i--;
    }
    if (i === at - 1 || i < start) continue;
    if (bytes[i] >= 0x30 && bytes[i] <= 0x39) return true;
    // A comment runs to the end of its line, so a % on the line before may be hiding the number.
    if (lineBreak) {
      for (let j = i; j >= start && j > i - 4096 && bytes[j] !== 10 && bytes[j] !== 13; j--) if (bytes[j] === 0x25) return true;
    }
  }
  return false;
}

/**
 * A PDF stream's bytes unpacked. The line break before "endstream" isn't part of the data, and Deno's unpacker
 * throws on bytes past the end before giving anything back, so it is dropped first. The data itself can end in
 * one of those bytes, so the whole stream is tried too.
 */
async function inflateStream(data: Uint8Array, limit: number): Promise<Uint8Array | null> {
  let end = data.length;
  if (data[end - 1] === 10) end--;
  if (data[end - 1] === 13) end--;
  // Packed data that breaks off counts as none: a reader that goes by /Length may unpack more of it than we can.
  const trimmed = end < data.length ? await inflate(data.subarray(0, end), "deflate", limit, true) : null;
  return trimmed ?? await inflate(data, "deflate", limit, true);
}

/** Where a stream's data ends by its /Length, when that is a number in its dictionary and "endstream" follows it; -1 otherwise. */
function lengthEnd(bytes: Uint8Array, dictionary: number, stream: number, start: number): number {
  const length = /\/Length\s+(\d{1,10})(?![\d\s]*R)/.exec(latin1(bytes.subarray(dictionary, stream)))?.[1];
  if (length === undefined) return -1;
  const stop = start + Number(length);
  let after = stop;
  while (after < bytes.length && after - stop < 16 && PDF_SPACE.has(bytes[after])) after++;
  return matchesAt(bytes, END_STREAM, after) ? stop : -1;
}

// What a reader may unpack a stream with (pdf.js knows Brotli and the short JPX too). Only FlateDecode (Fl for
// short) is unpacked here.
const PDF_FILTERS = new Set([
  "FlateDecode", "Fl", "ASCIIHexDecode", "AHx", "ASCII85Decode", "A85", "LZWDecode", "LZW", "RunLengthDecode", "RL",
  "CCITTFaxDecode", "CCF", "JBIG2Decode", "DCTDecode", "DCT", "JPXDecode", "JPX", "BrotliDecode", "Crypt",
]);

/**
 * How many times packed objects are deflated, by every /Filter between `from` and their stream, so one put
 * there to mislead is counted too. Null when one asks for a filter that isn't unpacked here, or they disagree.
 */
function pdfInflations(bytes: Uint8Array, from: number, stream: number): number | null {
  const text = latin1(bytes.subarray(from, stream)).replace(/#([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  const nameEnd = /[\s/[\]<>(){}%]/;
  let times: number | undefined;
  // Read by hand, a short way at a time: a pattern running from each /Filter[ to a "]" that never came took
  // time that grew with the square of the file.
  for (let at = text.indexOf("/F"); at >= 0; at = text.indexOf("/F", at + 1)) {
    // pdf.js takes /F, the short name inline pictures use, as a stream's filter too. /F is also a file's name or
    // an annotation's flags elsewhere, so it counts only when it names filters.
    const short = at + 2 >= text.length || nameEnd.test(text[at + 2]);
    if (!short && text.slice(at + 2, at + 7) !== "ilter") continue;
    let i = at + (short ? 2 : 7);
    // /FilterX is another name.
    if (i < text.length && !nameEnd.test(text[i])) continue;
    while (i < text.length && PDF_SPACE.has(text.charCodeAt(i))) i++;
    let value: string;
    if (text[i] === "[") {
      const close = text.slice(i, i + 1024).indexOf("]");
      // A list that doesn't close soon, or holds another list, can't be followed here.
      if (close < 0 || text.slice(i + 1, i + close).includes("[")) {
        if (short) continue;
        return null;
      }
      value = text.slice(i, i + close + 1);
    } else if (text[i] === "/") {
      let j = i + 1;
      while (j < text.length && j - i < 128 && !nameEnd.test(text[j])) j++;
      value = text.slice(i, j);
    } else if (/\d/.test(text[i] ?? "") && !short) {
      // Kept in another object.
      return null;
    } else {
      continue;
    }
    const names = [...value.matchAll(/\/([^\s/[\]<>(){}%]*)/g)].map((n) => n[1]);
    // A list with more than names in it: can't be followed here.
    const onlyNames = !(value.startsWith("[") && value.slice(1, -1).replace(/\/[^\s/[\]<>(){}%]*/g, "").trim());
    if (short && (!onlyNames || names.length === 0 || !names.every((name) => PDF_FILTERS.has(name)))) continue;
    if (!onlyNames) return null;
    // A password handler's or a signature's /Filter is not a stream's.
    if (value.startsWith("/") && !PDF_FILTERS.has(names[0])) continue;
    if (!names.every((name) => name === "FlateDecode" || name === "Fl")) return null;
    if (times !== undefined && times !== names.length) return null;
    times = names.length;
  }
  return times ?? 0;
}

export async function inspectPdf(bytes: Uint8Array): Promise<Finding[]> {
  if (find(bytes, PDF_START, 0, Math.min(bytes.length, 1024)) < 0) return ["mismatch"];
  const names = new Set<string>();
  let unpacked = 0;
  // Set when some of its packed objects could not be opened to look inside.
  let sealed = false;
  // Names are only read outside the streams, whose bytes are images and fonts
  // and would give false alarms. The one kind of stream that holds objects is
  // unpacked and read too.
  let at = 0;
  while (at < bytes.length) {
    let stream = find(bytes, STREAM, at);
    // "endstream" holds the word too, and so can a comment: a stream starts with it on a line of its own,
    // straight after its dictionary. Anything else is read as ordinary bytes, so nothing hides behind it.
    while (stream >= 0 && !((bytes[stream + 6] === 10 || (bytes[stream + 6] === 13 && bytes[stream + 7] === 10)) && afterDictionary(bytes, stream))) {
      stream = find(bytes, STREAM, stream + 1);
    }
    const until = stream < 0 ? bytes.length : stream;
    // What comes before the stream, its own dictionary last.
    const before = new Set<string>();
    pdfNames(bytes, at, until, before);
    for (const name of before) names.add(name);
    if (stream < 0) break;
    const start = stream + (bytes[stream + 6] === 13 ? 8 : 7);
    const dictionary = dictionaryStart(bytes, at, stream);
    // The data runs for its /Length, as a reader takes it, so the word "endstream" inside it ends nothing.
    const byLength = lengthEnd(bytes, dictionary, stream, start);
    const stop = byLength >= 0 ? byLength : find(bytes, END_STREAM, start);
    if (stop < 0) return ["unreadable"];
    // What kind of stream it is. Read as names, so one written in escapes (/Obj#53tm) is still seen for
    // what it is. One that doesn't say it holds objects but is laid out as one (/N and /First) is read as one too.
    const own = new Set<string>();
    pdfNames(bytes, dictionary, stream, own);
    if (before.has("ObjStm") || (own.has("N") && own.has("First"))) {
      const times = pdfInflations(bytes, at, stream);
      if (times === 0) {
        // Not packed at all: its objects are there to read.
        pdfNames(bytes, start, stop, names);
      } else {
        // Predictors shuffle the bytes again after unpacking, and aren't undone here.
        let objects: Uint8Array | null = times === null || before.has("Predictor") ? null : bytes.subarray(start, stop);
        for (let i = 0; objects && i < (times ?? 0); i++) {
          const limit = PDF_UNPACK_LIMIT - unpacked;
          objects = limit <= 0 ? null : await inflateStream(objects, limit);
          if (objects) unpacked += objects.length;
          // Stopped at the limit, the rest is unread, and a reader unpacks it all: it can't be said to be clean.
          if (objects && objects.length >= limit) objects = null;
        }
        if (objects) pdfNames(objects, 0, objects.length, names);
        else sealed = true;
      }
    } else if (holdsObjects(bytes, start, stop)) {
      // Objects tucked between a made-up "stream" and "endstream" are still objects to a reader that goes straight to them.
      pdfNames(bytes, start, stop, names);
    }
    at = find(bytes, END_STREAM, stop) + END_STREAM.length;
  }
  const found: Finding[] = [];
  // Packed objects that won't open are how a password-protected PDF looks. In one that isn't, they mean damage.
  if (names.has("Encrypt")) found.push("locked");
  else if (sealed) found.push("unreadable");
  if (names.has("JavaScript") || names.has("JS") || names.has("Launch")) found.push("pdfActive");
  // Files attached inside the PDF, and the XFA kind of form, which is a program of its own.
  if (names.has("EmbeddedFile") || names.has("EmbeddedFiles") || names.has("XFA")) found.push("pdfFiles");
  return found;
}
