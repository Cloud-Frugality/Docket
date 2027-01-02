// Rich text read as Word reads it, for a template or a field that fetches from somewhere else.

import { ascii, find, isElsewhere, isOtherComputer, latin1 } from "./file-inspection-reading.ts";

const isLetter = (b: number | undefined) => b !== undefined && ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a));

/**
 * Reads the rich text group open at `from` as Word does: control words left out, \\, \{, \}, \'hh and \uN read
 * as the characters they stand for. Each character goes to `char`, each control word to `word` with how deep in
 * groups it is (1 the group read), and `closed` hears each group inside end, with how deep that leaves it.
 * Gives back where the group ends, so it is read once.
 */
function rtfWalk(
  bytes: Uint8Array,
  from: number,
  char: (c: string) => void,
  word: (name: string, depth: number) => void,
  closed: (depth: number) => void = () => {},
): number {
  // How many characters stand in after each \uN, which each group sets for itself.
  const skips = [1];
  let skip = 0;
  const add = (c: string) => {
    if (skip > 0) skip--;
    else char(c);
  };
  let i = from;
  for (; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x7b) {
      skips.push(skips[skips.length - 1]);
    } else if (b === 0x7d) {
      skips.pop();
      if (skips.length === 0) break;
      closed(skips.length);
    } else if (b === 10 || b === 13) {
      // Line breaks in rich text are not part of its text.
    } else if (b !== 0x5c) {
      add(String.fromCharCode(b));
    } else if (bytes[i + 1] === 0x27) {
      const code = Number.parseInt(String.fromCharCode(bytes[i + 2], bytes[i + 3]), 16);
      if (!Number.isNaN(code)) add(String.fromCharCode(code));
      i += 3;
    } else if (isLetter(bytes[i + 1])) {
      // A control word: letters, perhaps a number, and a space that only ends it. Read by hand, as a file can be
      // nothing but these.
      let j = i + 1;
      let name = "";
      while (name.length < 32 && isLetter(bytes[j])) name += String.fromCharCode(bytes[j++]);
      const digits = bytes[j] === 0x2d ? j + 1 : j;
      let k = digits;
      while (k - digits < 10 && bytes[k] >= 0x30 && bytes[k] <= 0x39) k++;
      const value = k > digits ? Number(latin1(bytes.subarray(j, k))) : undefined;
      if (k === digits) k = j;
      i = bytes[k] === 0x20 ? k : k - 1;
      if (name === "u" && value !== undefined) {
        char(String.fromCharCode(value & 0xffff));
        skip = skips[skips.length - 1];
      } else if (name === "uc" && value !== undefined) {
        skips[skips.length - 1] = value;
      } else if (name === "bin" && value !== undefined) {
        // Raw bytes, which may be braces that don't count.
        i += Math.max(0, value);
      } else {
        word(name, skips.length);
      }
    } else {
      if (bytes[i + 1] === 0x5c || bytes[i + 1] === 0x7b || bytes[i + 1] === 0x7d) add(String.fromCharCode(bytes[i + 1]));
      i++;
    }
  }
  return i;
}

/**
 * The text of the rich text group open at `from`, as Word reads it, the groups inside joined on. Each `word`
 * inside (another template) starts a new piece, after a zero. Also where the group ends.
 */
function rtfText(bytes: Uint8Array, from: number, word: string): { text: string; end: number } {
  let text = "";
  const end = rtfWalk(bytes, from, (c) => (text += c), (name) => {
    if (name === word) text += "\0";
  });
  return { text, end };
}

// Where a field inside another field's instruction stands: Word works it out first and puts what it gives there.
const NESTED = "\u0001";

/**
 * The instructions of the field whose instruction group opens at `from`, and of every field inside it, as Word
 * reads them: a field inside another leaves NESTED in its place, and the text after it goes back to the outer one.
 */
function rtfInstructions(bytes: Uint8Array, from: number): { instructions: string[]; end: number } {
  // The fields being read, innermost last: the instruction so far, how deep the field's group is, and how deep
  // its instruction's group is while that is being read.
  const open: { text: string; depth: number; reading: number }[] = [{ text: "", depth: 0, reading: 1 }];
  const instructions: string[] = [];
  const end = rtfWalk(
    bytes,
    from,
    (c) => {
      const field = open[open.length - 1];
      if (field.reading > 0) field.text += c;
    },
    (name, depth) => {
      const field = open[open.length - 1];
      if (name === "field") {
        if (field.reading > 0) field.text += NESTED;
        open.push({ text: "", depth, reading: 0 });
      } else if (name === "fldinst") {
        // One without \field of its own is read as a field inside all the same.
        if (field.reading > 0 || field.depth === 0) {
          field.text += NESTED;
          open.push({ text: "", depth, reading: depth });
        } else {
          field.reading = depth;
        }
      }
    },
    (depth) => {
      const field = open[open.length - 1];
      if (field.reading > depth) field.reading = 0;
      if (open.length > 1 && field.depth > depth) instructions.push(open.pop()!.text);
    },
  );
  for (const field of open) instructions.push(field.text);
  return { instructions, end };
}

const RTF_TEMPLATE = ascii("\\template");

/** Whether rich text names a template to fetch from somewhere else as it opens. One on the author's own disk is ordinary. */
export function rtfFetchesTemplate(bytes: Uint8Array): boolean {
  let end = -1;
  for (let at = find(bytes, RTF_TEMPLATE); at >= 0; at = find(bytes, RTF_TEMPLATE, at + 1)) {
    if (at < end) continue;
    const read = rtfText(bytes, at + RTF_TEMPLATE.length, "template");
    end = read.end;
    if (read.text.split("\0").some(isElsewhere)) return true;
  }
  return false;
}

const RTF_FIELD = ascii("\\fldinst");
// Fields that fetch what they name as the document opens or is updated: a picture (only another computer's hands
// over the reader's sign-in, as in Office files), another document's text, or a linked object.
const FETCHING_FIELDS: Record<string, (target: string) => boolean> = {
  includepicture: isOtherComputer,
  import: isOtherComputer,
  includetext: isElsewhere,
  include: isElsewhere,
  link: isElsewhere,
};

/**
 * Whether rich text has a field that fetches from somewhere else, or a DDE one, which starts a program for
 * its data. A field is read as Word reads it, so escapes, split words and capitals hide nothing.
 */
export function rtfFieldsFetch(bytes: Uint8Array): boolean {
  let end = -1;
  for (let at = find(bytes, RTF_FIELD); at >= 0; at = find(bytes, RTF_FIELD, at + 1)) {
    // A field inside another was read with it.
    if (at < end) continue;
    const read = rtfInstructions(bytes, at + RTF_FIELD.length);
    end = read.end;
    for (const instruction of read.instructions) {
      const [name = "", ...args] = instruction.replace(/\s+/g, " ").trim().slice(0, 4096).match(/"[^"]*"?|[^\s"]+/g) ?? [];
      const field = name.toLowerCase();
      // A name another field makes can't be known before Word works it out.
      if (field === "dde" || field === "ddeauto" || field.includes(NESTED)) return true;
      const fetches: ((target: string) => boolean) | undefined = FETCHING_FIELDS[field];
      if (!fetches) continue;
      // Nor can an address another field makes.
      if (args.some((arg) => arg.includes(NESTED))) return true;
      // Backslashes are doubled again for the field, so however many an address starts with, it is another computer's.
      if (args.slice(0, 6).some((arg) => fetches(arg.replace(/^"|"$/g, "").replace(/^\\{2,}/, "\\\\")))) return true;
    }
  }
  return false;
}
