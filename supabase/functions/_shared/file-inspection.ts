// Looks inside an uploaded file and refuses what should not be stored. No
// database here, so the tests run this file.
//
// This is not antivirus. It checks two things a name can't tell us: that the
// file really is the kind its name says, and that it carries none of the usual
// ways a document does harm when opened: macros, a PDF that runs scripts or
// launches programs or carries other files, a program tucked inside an Office
// file or attached to an email, a template or object pulled from elsewhere, an
// object embedded in rich text. A file that can't be read well enough to check
// is refused too.
//
// Each check is the organisation's to switch off (UPLOAD_CHECKS, mirrored in
// the Windows app). A file is read for everything
// it has wrong with it, and refused for the first of those still switched on.
//
// Here are the checks that open one file inside another, as they call each
// other. The readers they use are in file-inspection-reading.ts, and the older
// Office container, PDF and rich text in file-inspection-ole.ts, -pdf.ts and -rtf.ts.

import { inspectPdf, PDF_START } from "./file-inspection-pdf.ts";
import {
  compound,
  MACRO_ENTRY,
  OLE,
  type OleEntry,
  packagedFile,
  presentationObjects,
  VBA_PROJECT,
  workbookFindings,
} from "./file-inspection-ole.ts";
import {
  ascii,
  attributeValues,
  cssPlain,
  decodedText,
  emailPartNames,
  find,
  htmlPlain,
  isElsewhere,
  isOtherComputer,
  isProgramName,
  latin1,
  mailBytes,
  mailParts,
  matchesAt,
  MAX_NESTING,
  MAX_OBJECT_READ,
  MAX_OBJECTS_READ,
  MAX_RELS_READ,
  MAX_TEXT_READ,
  MAX_TYPES_READ,
  namesProgram,
  partName,
  PK_FILE,
  PREFIX,
  PROGRAM,
  relationshipFindings,
  relationshipTags,
  tagsNamed,
  textOf,
  u16,
  unnamedAttachments,
  xmlPlain,
  zipBytes,
  zipEntries,
  zipPieces,
} from "./file-inspection-reading.ts";
import { rtfFetchesTemplate, rtfFieldsFetch } from "./file-inspection-rtf.ts";
import { uploadKindOf } from "./upload-rules.ts";

/** What can be wrong with a file, worst first, and what the person is told. */
export const REFUSED = {
  mismatch: "This file's contents are not what its name says, so it was refused.",
  unreadable: "This file is damaged or can't be checked, so it was refused.",
  macros: "This file contains macros, which are not allowed. Save it without macros and upload it again.",
  pdfActive: "This PDF runs scripts or launches programs, which is not allowed.",
  pdfFiles: "This PDF carries other files inside it or uses an XFA form, which is not allowed.",
  program: "This file has a program inside it, which is not allowed.",
  template: "This file loads a template, an object or a picture from somewhere else when it is opened, which is not allowed.",
  rtfObject: "This file has an embedded object, which is not allowed in rich text.",
  locked: "This file is password-protected, so it can't be checked. Remove the password and upload it again.",
} as const;
export type Finding = keyof typeof REFUSED;

/** The checks an organisation can switch off, each with the findings it stands for. */
export const UPLOAD_CHECKS = ["contents", "macros", "pdf_scripts", "pdf_files", "programs", "templates", "rtf_objects", "locked"] as const;
export type UploadCheck = (typeof UPLOAD_CHECKS)[number];

const CHECK_OF: Record<Finding, UploadCheck> = {
  mismatch: "contents",
  unreadable: "contents",
  macros: "macros",
  pdfActive: "pdf_scripts",
  pdfFiles: "pdf_files",
  program: "programs",
  template: "templates",
  rtfObject: "rtf_objects",
  locked: "locked",
};

/** The checks switched off, as stored or as sent: known ones only, each once. Null when it isn't a list. */
export function parseChecksOff(raw: unknown): UploadCheck[] | null {
  if (!Array.isArray(raw)) return null;
  return UPLOAD_CHECKS.filter((check) => raw.includes(check));
}

// The folder an Office file keeps its main part in, by the end of its name.
const OFFICE_FOLDER: Record<string, string> = { docx: "word/", xlsx: "xl/", pptx: "ppt/", vsdx: "visio/" };

// In OpenDocument a link is an attribute (xlink:href, under any prefix) of the element it belongs to.
const ODF_LINK = new RegExp(`<(${PREFIX}[^\\s<>/=:"'!?]+)|\\s[^\\s<>/=:"']+:href\\s*=\\s*(?:"([^"<]*)"|'([^'<]*)')`, "g");
// The elements that keep Basic or other script inside the document's own text, as a document saved with its macros inline has them.
const ODF_SCRIPT = /^(script|libraries|library-embedded|source-code)$/i;
// A workbook's link that starts another program for its data (DDE).
const DDE_LINK = new RegExp(`<${PREFIX}ddeLink(?=[\\s/>])`, "i");
// The elements that bring something in to show as part of the document, as a relationship's object, frame or sub-document does.
const ODF_FETCHED = /^(object|object-ole|floating-frame|section-source|plugin|applet|table-source)$/;

/** `depth` counts the documents it is imported inside, and `budget` is what is left to read of the whole upload. */
async function inspectZip(bytes: Uint8Array, ending: string, depth = 0, budget = { left: MAX_OBJECTS_READ }): Promise<Finding[]> {
  const entries = zipEntries(bytes);
  if (!entries) {
    if (!matchesAt(bytes, OLE, 0)) return ["mismatch"];
    // A password-protected Office file is not a zip at all: it is the older container with the locked file in a
    // stream at its top, beside how it was locked. Anything else is an older Office file under a newer name, read as one too.
    const file = compound(bytes);
    const atTop = (name: string) => file?.entries.some((e) => e.type === 2 && e.parent === 0 && e.name === name) ?? false;
    return atTop("EncryptionInfo") && atTop("EncryptedPackage") ? ["locked"] : ["mismatch", ...(await inspectOle(bytes, "", depth, budget))];
  }
  // Real parts never share bytes, so together they are smaller than the file. Parts laid over each other would be unpacked again and again.
  if (entries.reduce((sum, e) => sum + e.size, 0) > bytes.length) return ["unreadable"];
  const names = entries.map((e) => e.name);
  const found: Finding[] = [];
  const office = OFFICE_FOLDER[ending];
  if (office) {
    if (!names.includes("[Content_Types].xml") || !names.some((n) => n.startsWith(office))) return ["mismatch"];
    // A macro project, or one of Excel's older macro sheets, by its name or by what the file says its parts are.
    if (names.some((n) => /vbaProject|vbaData|macrosheets?\//i.test(n))) found.push("macros");
    const types = entries.find((e) => e.name === "[Content_Types].xml");
    const kinds = types ? await zipBytes(bytes, types, MAX_TYPES_READ) : null;
    const listed = kinds && !kinds.cut ? decodedText(kinds.data, true) : null;
    if (listed === null || /<!ENTITY/i.test(listed)) found.push("unreadable");
    else if (/vbaProject|vbaData|macroEnabled|macrosheet/i.test(xmlPlain(listed))) found.push("macros");
  } else {
    // OpenDocument: says what it is in a file called mimetype, and keeps macros in Basic or Scripts.
    if (!names.includes("mimetype") || !names.includes("content.xml")) return ["mismatch"];
    if (names.some((n) => n.startsWith("Basic/") || n.startsWith("Scripts/"))) found.push("macros");
  }
  if (names.some((n) => PROGRAM.test(n))) found.push("program");
  // The parts that are embedded objects, the ones Word imports as text as it opens (altChunks), and a workbook's
  // links to other workbooks, as the relationships and links name them: Office finds them that way, whatever folder they are in.
  const objects = new Set<string>();
  const chunks = new Set<string>();
  const links = new Set<string>();
  // A file can name a template, a linked object, a frame or a sub-document to
  // fetch as it opens, which is how a clean-looking file brings macros or an
  // exploit in. Only one fetched from elsewhere counts: most documents name a
  // template on the author's own disk, which does nothing anywhere else, and
  // a link to a web page fetches nothing until it is clicked.
  let relsLeft = MAX_RELS_READ;
  // Office reads part names in any case.
  for (const part of entries.filter((e) => /\.rels$/i.test(e.name))) {
    const read = relsLeft > 0 ? await zipBytes(bytes, part, relsLeft) : null;
    if (read === null || read.cut) {
      found.push("unreadable");
      if (relsLeft <= 0 || read?.cut) break;
      continue;
    }
    relsLeft -= read.data.length;
    // The tag may carry a prefix, and its values may be written in character references.
    const written = decodedText(read.data, true);
    const relationships = written === null ? null : relationshipTags(written);
    if (!relationships) {
      found.push("unreadable");
      continue;
    }
    // A .rels file sits in _rels beside the part it is about, and its targets start from that part's folder.
    const rels = part.name.toLowerCase().lastIndexOf("_rels/");
    const folder = rels >= 0 ? part.name.slice(0, rels) : part.name.slice(0, part.name.lastIndexOf("/") + 1);
    for (const relationship of relationships) {
      found.push(...relationshipFindings(relationship));
      const types = attributeValues(relationship, "Type").map((type) => type.trim());
      for (const target of attributeValues(relationship, "Target")) {
        if (types.some((type) => /\/(oleObject|package)$/i.test(type))) objects.add(partName(folder, target));
        if (types.some((type) => /\/aFChunk$/i.test(type))) chunks.add(partName(folder, target));
        if (types.some((type) => /\/externalLink$/i.test(type))) links.add(partName(folder, target));
      }
    }
  }
  const textLeft = { left: MAX_TEXT_READ };
  // A workbook's link to a DDE server starts that program for its data, as a DDE field in rich text does.
  for (const part of entries.filter((e) => /(^|\/)externalLinks\/[^/]+$/i.test(e.name) || links.has(e.name.toLowerCase()))) {
    const read = await zipPieces(bytes, part, textLeft, (piece) => {
      if (DDE_LINK.test(piece)) found.push("template");
    });
    if (!read) found.push("unreadable");
  }
  if (!office) {
    // OpenDocument has no relationship files: its links are in its content and styles, held to the same rules.
    for (const part of entries.filter((e) => /(^|\/)(content|styles)\.xml$/i.test(e.name))) {
      const folder = part.name.slice(0, part.name.lastIndexOf("/") + 1);
      const read = await zipPieces(bytes, part, textLeft, (piece) => {
        // A tag is never cut in two, so a link's element is always in the same piece.
        let element = "";
        for (const m of piece.matchAll(ODF_LINK)) {
          if (m[1] !== undefined) {
            element = m[1].slice(m[1].indexOf(":") + 1);
            // Basic kept inline, which LibreOffice loads as it would from the Basic folder.
            if (ODF_SCRIPT.test(element)) found.push("macros");
            continue;
          }
          const target = xmlPlain(m[2] ?? m[3]);
          // A link the reader clicks fetches nothing until then.
          if (element === "a") continue;
          if ((ODF_FETCHED.test(element) && isElsewhere(target)) || isOtherComputer(target)) found.push("template");
          else if (element === "object-ole") objects.add(partName(folder, target));
        }
      });
      if (!read) found.push("unreadable");
    }
  }
  // A program can also be wrapped as a packaged object, which Office shows as an icon to double-click.
  // An embedded PDF or spreadsheet is wrapped the same way and is fine: only a program's name counts.
  // Every embedded object is read, whatever it is called, since its name is the document's to choose.
  for (const object of entries.filter((e) => /embeddings\/[^/]+$/i.test(e.name) || objects.has(e.name.toLowerCase()))) {
    const read = budget.left > 0 ? await zipBytes(bytes, object, Math.min(MAX_OBJECT_READ, budget.left)) : null;
    if (read === null || read.cut) {
      // Too much to read, or packed in a way that can't be opened: it can't be said to be clean.
      if (budget.left <= 0 || read?.cut) {
        found.push("unreadable");
        break;
      }
      continue;
    }
    budget.left -= read.data.length;
    if (namesProgram(read.data)) found.push("program");
    // An older Office file embedded whole is opened as one, so a macro project in it is found; a newer one names its own.
    if (matchesAt(read.data, OLE, 0)) found.push(...(await inspectOle(read.data, "", depth + 1, budget)).filter((f) => f !== "mismatch"));
    else if (zipEntries(read.data)) found.push(...(await nestedZipFindings(read.data, depth + 1, budget)));
  }
  // Text Word imports into the document as it opens, checked as it would be on its own.
  for (const chunk of entries.filter((e) => chunks.has(e.name.toLowerCase()))) {
    const read = budget.left > 0 ? await zipBytes(bytes, chunk, Math.min(MAX_OBJECT_READ, budget.left)) : null;
    if (read === null || read.cut) {
      found.push("unreadable");
      continue;
    }
    budget.left -= read.data.length;
    found.push(...(await chunkFindings(read.data, depth, budget)));
  }
  return found;
}

// What a web page names in its tags and its style, any of which may be fetched as it is drawn.
const PAGE_ADDRESS = /=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))|url\(\s*["']?([^"')]{0,2048})/gi;

/** Text Word imports into a document as it opens (an altChunk): rich text, another Word document, or a web page. */
async function chunkFindings(data: Uint8Array, depth: number, budget: { left: number }): Promise<Finding[]> {
  if (depth >= MAX_NESTING) return ["unreadable"];
  if (/^\s*\{\\rtf/.test(head(data, 64))) return findings(data.subarray(data.indexOf(0x7b)), "imported.rtf");
  if (zipEntries(data)) return (await inspectZip(data, "docx", depth + 1, budget)).filter((f) => f !== "mismatch");
  // A web page, on its own or as an MHT with its parts packed in base64 or quoted-printable, each read in the
  // encoding it is in. One that can't be read that way can't be checked.
  const page = decodedText(data, false);
  const parts = page === null ? null : mailParts(page);
  if (page === null || !parts) return ["unreadable"];
  const texts = [page];
  for (const part of parts) {
    const encoding = /^content-transfer-encoding:\s*(base64|quoted-printable)/im.exec(part.head)?.[1].toLowerCase();
    // Only the text parts are pages: a picture's bytes are not.
    if (!encoding || (/^content-type:/im.test(part.head) && !/^content-type:\s*text\//im.test(part.head))) continue;
    const unpacked = mailBytes(part.body, encoding);
    const text = unpacked ? decodedText(unpacked, false) : null;
    if (text === null) return ["unreadable"];
    texts.push(text);
  }
  const found: Finding[] = [];
  if (texts.some((text) => /editdata\.mso/i.test(text))) found.push("macros");
  // Anything it names on another computer counts, a link included: Word fetches a page's pictures and frames as
  // it imports it, and a link can't be told apart from those here. An address is read as a browser reads it, and
  // one that starts with a reference that isn't known here could be anything.
  for (const text of texts) {
    for (const m of text.matchAll(PAGE_ADDRESS)) {
      const written = m[4] !== undefined ? cssPlain(m[4]) : (m[1] ?? m[2] ?? m[3]);
      const address = htmlPlain(written);
      // eslint-disable-next-line no-control-regex
      if (isOtherComputer(address) || (/^[\u0000-\u0020]*&[a-z]/i.test(address) && /[\\/]/.test(address))) found.push("template");
    }
  }
  return found;
}

/**
 * A zip inside something else: an Office or OpenDocument file is checked as one, and any other zip as an
 * archive, each file in it held to the rules it would be held to on its own.
 */
async function nestedZipFindings(data: Uint8Array, depth: number, budget: { left: number }): Promise<Finding[]> {
  if (depth > MAX_NESTING) return ["unreadable"];
  const entries = zipEntries(data);
  if (!entries) return ["unreadable"];
  const names = entries.map((e) => e.name);
  const office = names.includes("[Content_Types].xml") ? Object.keys(OFFICE_FOLDER).find((kind) => names.some((n) => n.startsWith(OFFICE_FOLDER[kind]))) : undefined;
  const kind = office ?? (names.includes("mimetype") && names.includes("content.xml") ? "odt" : undefined);
  if (kind) return (await inspectZip(data, kind, depth, budget)).filter((f) => f !== "mismatch");
  if (entries.reduce((sum, e) => sum + e.size, 0) > data.length) return ["unreadable"];
  const found: Finding[] = [];
  for (const entry of entries) {
    // Folders, and files with nothing in them (an empty deflated file is two bytes).
    if (entry.name.endsWith("/") || entry.size === 0 || (entry.method === 8 && entry.size <= 2)) {
      found.push(...nameFindings(entry.name));
      continue;
    }
    if ((entry.flags & 1) !== 0) {
      found.push(...nameFindings(entry.name), "locked");
      continue;
    }
    const read = budget.left > 0 ? await zipBytes(data, entry, Math.min(MAX_OBJECT_READ, budget.left)) : null;
    if (read === null || read.cut) {
      found.push(...nameFindings(entry.name), "unreadable");
      if (budget.left <= 0 || read?.cut) break;
      continue;
    }
    budget.left -= read.data.length;
    found.push(...(await attachedFindings(entry.name, read.data, depth + 1, budget)));
  }
  return found;
}

// Office files that carry macros by design, whatever is inside them.
const MACRO_KIND = /\.(docm|dotm|xlsm|xltm|xlam|xla|pptm|potm|ppsm|ppam|ppa|sldm|vsdm|vstm|vssm)$/i;
// Archives that aren't zips, which can't be opened here to see what is in them.
const OTHER_ARCHIVE = /\.(7z|rar|cab|iso|img|vhdx?|gz|tgz|tar|bz2|xz|lzh|lha|arj|ace|zipx|z)$/i;

/** What a file's name alone says is wrong with it, as an attachment or inside an archive. */
function nameFindings(name: string): Finding[] {
  const plain = name.trim().replace(/[. ]+$/, "");
  return [...(PROGRAM.test(plain) ? ["program" as const] : []), ...(MACRO_KIND.test(plain) ? ["macros" as const] : [])];
}

/**
 * A file inside another (an email's attachment, a file in an archive), held to the rules it would be held to
 * uploaded on its own: checked as the kind its name says and, when it isn't that, as the kind its bytes start like.
 */
async function attachedFindings(name: string, data: Uint8Array, depth: number, budget: { left: number }): Promise<Finding[]> {
  // How deep it is counts where something is opened inside it: a message, an archive, an Office file's objects.
  const found = nameFindings(name);
  const plain = name.trim().replace(/[. ]+$/, "");
  if (/\.(eml|msg)$/i.test(plain)) return [...found, ...(await inspectMail(data, depth, budget))];
  if (zipEntries(data)) return [...found, ...(await nestedZipFindings(data, depth, budget))];
  if (OTHER_ARCHIVE.test(plain)) return [...found, "unreadable"];
  const own: Finding[] = uploadKindOf(plain) ? await findings(data, plain, depth, budget) : ["mismatch"];
  found.push(...own.filter((f) => f !== "mismatch"));
  if (own.includes("mismatch")) found.push(...(await asWhatItIs(data, depth, budget)));
  return found;
}

/**
 * An Office document saved as XML, which opens in Word or Excel, held to the rules its zip form is as far as
 * one file carries them. Any other XML is only data.
 */
async function inspectOfficeXml(bytes: Uint8Array, depth = 0, budget = { left: MAX_OBJECTS_READ }): Promise<Finding[]> {
  // Read in the encoding it is in: one that can't be read can't be said not to be an Office document.
  const text = decodedText(bytes, true);
  if (text === null) return ["unreadable"];
  if (!/<\?mso-application\b/i.test(text)) return [];
  const found: Finding[] = [];
  // It can carry a macro project as any Word file can.
  if (/vbaProject|vbaData|macrosPresent\s*=\s*["']yes|editdata\.mso/i.test(xmlPlain(text))) found.push("macros");
  // A whole package in one file keeps its relationships as the zip does, and Word 2003's own XML names its template itself.
  const relationships = relationshipTags(text);
  const templates = tagsNamed(text, "attachedTemplate");
  const parts = tagsNamed(text, "part");
  const binaries = tagsNamed(text, "binaryData");
  if (!relationships || !templates || !parts || !binaries) found.push("unreadable");
  for (const relationship of relationships ?? []) found.push(...relationshipFindings(relationship));
  for (const { tag } of templates ?? []) if (attributeValues(tag, "val").some(isElsewhere)) found.push("template");
  // Its parts travel inside it in base64: one named as a program, or an older Office file, which is how an
  // embedded object or a packaged program is kept, is checked as it would be in the zip.
  for (const { tag } of parts ?? []) if (attributeValues(tag, "name").some(isProgramName)) found.push("program");
  for (const { end } of binaries ?? []) {
    const close = text.indexOf("<", end);
    const content = text.slice(end, close < 0 ? text.length : close);
    // An older Office file starts 0M8R4KGx in base64.
    if (!/^\s*0M8R4KGx/.test(content)) continue;
    const data = budget.left > 0 ? mailBytes(content, "base64") : null;
    if (!data) {
      found.push("unreadable");
      continue;
    }
    budget.left -= data.length;
    if (namesProgram(data)) found.push("program");
    found.push(...(await inspectOle(data, "", depth + 1, budget)).filter((f) => f !== "mismatch"));
  }
  return found;
}

/** `budget` is what is left to read of the whole upload, shared with everything it is nested in. */
async function inspectOle(bytes: Uint8Array, ending: string, depth = 0, budget = { left: MAX_OBJECTS_READ }): Promise<Finding[]> {
  if (!matchesAt(bytes, OLE, 0)) return ["mismatch"];
  if (depth > MAX_NESTING) return ["unreadable"];
  const file = compound(bytes);
  // Not a container that can be opened: nothing in it can be said to be clean.
  if (!file) return [find(bytes, VBA_PROJECT) >= 0 ? "macros" : "unreadable"];
  const found: Finding[] = [];
  const streams = file.entries.filter((e) => e.type === 2);
  const named = (name: string) => streams.filter((e) => e.name.toLowerCase() === name.toLowerCase());
  /** A stream read whole, within what is left to read. Too much, or broken, and the file can't be checked. */
  const whole = (entry: OleEntry, most = MAX_OBJECT_READ): Uint8Array | null => {
    const limit = Math.min(most, budget.left);
    const got = limit > 0 ? file.read(entry, limit) : null;
    // Spent whether it reads or not, so many entries naming one broken or oversized stream can't be tried for free.
    budget.left -= Math.max(0, Math.min(entry.size, limit));
    if (!got || got.cut) {
      found.push("unreadable");
      return null;
    }
    return got.data;
  };

  if (find(bytes, VBA_PROJECT) >= 0 || file.entries.some((e) => e.type !== 0 && MACRO_ENTRY.test(e.name))) found.push("macros");
  // A password-protected Word file or presentation hides what is inside it.
  for (const entry of named("WordDocument")) {
    const start = file.read(entry, 32);
    if (start && (u16(start.data, 10) & 0x0100) !== 0) found.push("locked");
  }
  if (named("EncryptedSummary").length > 0) found.push("locked");
  // A workbook, the file's own or one embedded in a document, says what its sheets are.
  for (const entry of [...named("Workbook"), ...named("Book")]) {
    const book = whole(entry, MAX_OBJECTS_READ);
    if (book) found.push(...workbookFindings(book));
  }
  // A program wrapped as a packaged object, which Office shows as an icon to double-click: Word and Excel
  // keep each in a stream of this name, wherever in the file it is embedded.
  // The file inside is held to the rules it would be held to uploaded on its own, a PDF or an Office file included.
  for (const entry of named("\u0001Ole10Native")) {
    const object = whole(entry);
    if (object && namesProgram(object)) found.push("program");
    const wrapped = object ? packagedFile(object) : null;
    if (wrapped) found.push(...(await attachedFindings(wrapped.name, wrapped.data, depth + 1, budget)));
  }
  // An object some other program keeps as its own file, as Acrobat keeps an embedded PDF: checked as whatever it
  // starts like.
  for (const entry of named("CONTENTS")) {
    const object = whole(entry);
    if (object) found.push(...(await asWhatItIs(object, depth + 1, budget)));
  }
  // A presentation keeps its objects inside its main stream, packed. Each is a container of its own.
  for (const entry of named("PowerPoint Document")) {
    const deck = whole(entry, MAX_OBJECTS_READ);
    const user = streams.find((e) => e.parent === entry.parent && e.name.toLowerCase() === "current user");
    const currentUser = user ? file.read(user, 4096)?.data ?? null : null;
    for (const object of deck ? await presentationObjects(deck, currentUser, budget) : []) {
      if (!object) found.push("unreadable");
      else if (matchesAt(object, OLE, 0)) found.push(...(await inspectOle(object, "", depth + 1, budget)).filter((f) => f !== "mismatch"));
      else if (namesProgram(object)) found.push("program");
    }
  }
  // A newer Office document embedded in an older one keeps its zip in a stream of this name.
  for (const entry of named("Package")) {
    const object = whole(entry);
    if (object && zipEntries(object)) found.push(...(await nestedZipFindings(object, depth + 1, budget)));
  }

  if (ending === "msg") {
    // An Outlook message keeps each attachment in a storage of its own, with its names and its bytes as streams.
    // Only those names are read: a subject or an address that ends like a program's name is not an attachment.
    for (const [id, storage] of file.entries.entries()) {
      if (storage.type !== 1 || !/^__attach_version1\.0_#/i.test(storage.name)) continue;
      const kids = streams.filter((e) => e.parent === id);
      const names: string[] = [];
      // The long name first, then the short one.
      for (const entry of ["3707", "3704"].flatMap((tag) => kids.filter((e) => new RegExp(`^__substg1\\.0_${tag}001[EF]$`, "i").test(e.name)))) {
        const got = file.read(entry, 2048);
        if (!got) continue;
        const name = /F$/i.test(entry.name) ? new TextDecoder("utf-16le").decode(got.data) : latin1(got.data);
        // eslint-disable-next-line no-control-regex
        names.push(name.replace(/\u0000+$/, ""));
      }
      found.push(...names.flatMap(nameFindings));
      // Its bytes are held to the rules they would be held to uploaded on their own: a message attached is opened
      // too, and an Office file, a PDF or a zip is checked as one.
      const data = kids.find((e) => /^__substg1\.0_37010102$/i.test(e.name));
      const inner = data ? whole(data) : null;
      if (inner) found.push(...(await attachedFindings(names[0] ?? "", inner, depth + 1, budget)));
    }
    // A message embedded as an object sits in a storage inside the attachment; its own attachments are in the
    // same directory and were read above. Only how deep they go is counted here.
    for (const entry of file.entries.filter((e) => /^__substg1\.0_3701000D$/i.test(e.name))) {
      let levels = 0;
      for (let at = entry, n = 0; at && n < 64; at = file.entries[at.parent], n++) if (/^__substg1\.0_3701000D$/i.test(at.name)) levels++;
      if (levels > MAX_NESTING) found.push("unreadable");
    }
  }
  return found;
}

/**
 * An email as text (.eml) or as Outlook keeps it (.msg), checked. `depth` counts the messages it is attached inside,
 * and `budget` is what is left to read of the whole upload.
 */
async function inspectMail(bytes: Uint8Array, depth: number, budget = { left: MAX_OBJECTS_READ }): Promise<Finding[]> {
  if (depth > MAX_NESTING) return ["unreadable"];
  if (matchesAt(bytes, OLE, 0)) return (await inspectOle(bytes, "msg", depth, budget)).filter((f) => f !== "mismatch");
  const message = latin1(bytes);
  // An attachment named as a program or a macro-enabled Office file. A message attached as plain text has its headers in this text too.
  const found: Finding[] = emailPartNames(message).flatMap(nameFindings);
  const parts = mailParts(message);
  if (!parts) return [...found, "unreadable"];
  for (const part of parts) {
    const encoding = /^content-transfer-encoding:\s*(base64|quoted-printable)/im.exec(part.head)?.[1].toLowerCase();
    const names = [...new Set(emailPartNames(part.head).map((name) => name.trim()))];
    const isMail = /^content-type:\s*(?:message\/|application\/vnd\.ms-outlook)/im.test(part.head) || names.some((name) => /\.(eml|msg)$/i.test(name));
    // A file, attached or shown in the text: one with a name, or of a kind that is neither text nor more parts.
    const isFile = names.length > 0 || (/^content-type:/im.test(part.head) && !/^content-type:\s*(?:text\/|multipart\/|message\/)/im.test(part.head));
    found.push(...unnamedAttachments(part.head, part.body, encoding));
    // A message attached as it is was read with the rest of this one, its parts among these.
    if (isMail ? !encoding : !isFile) continue;
    // Packed in base64 or quoted-printable, it hides what it is until it is unpacked.
    const inner = part.body.length > budget.left ? null : encoding ? mailBytes(part.body, encoding) : Uint8Array.from(part.body, (c) => c.charCodeAt(0) & 0xff);
    if (!inner) {
      found.push("unreadable");
      continue;
    }
    budget.left -= part.body.length;
    if (isMail) found.push(...(await inspectMail(inner, depth + 1, budget)));
    // Held to the rules it would be held to uploaded on its own.
    else for (const name of names.length > 0 ? names : [""]) found.push(...(await attachedFindings(name, inner, depth + 1, budget)));
  }
  return found;
}

// ---------------------------------------------------------------- the rest

const startsWith = (bytes: Uint8Array, ...signature: number[]) => matchesAt(bytes, Uint8Array.from(signature), 0);

/** Plain text has no zero bytes, unless it is the two-byte kind, which says so in its first two. */
function looksLikeText(bytes: Uint8Array): boolean {
  if (startsWith(bytes, 0xff, 0xfe) || startsWith(bytes, 0xfe, 0xff)) return true;
  return bytes.subarray(0, 8192).indexOf(0) < 0;
}

const head = (bytes: Uint8Array, length = 4096) => latin1(bytes.subarray(0, length));

/**
 * What text a spreadsheet opens carries that runs: SYLK, which Excel reads from any text that starts "ID" and
 * which can hold Excel 4.0 macros, and a DDE formula (=cmd|'/c calc'!A0), which starts a program for its data.
 */
function sheetTextFindings(bytes: Uint8Array): Finding[] {
  const text = textOf(bytes);
  const lines = text.replace(/^(?:\ufeff|\u00ef\u00bb\u00bf)/, "").split(/\r\n|\r|\n/);
  const found: Finding[] = [];
  if (lines[0].startsWith("ID") && lines.some((line) => /^(?:C|F|O|NN|NE|NU|W|B|P);/.test(line))) found.push("macros");
  for (const line of lines) {
    const pipe = line.indexOf("|");
    // A cell that starts with = + - or @ is a formula; one with a | and then a ! names a program and what to ask it for.
    if (pipe >= 0 && line.indexOf("!", pipe) > pipe && /(?:^|[,;\t])[ "]*[=+\-@]/.test(line.slice(0, pipe))) {
      found.push("template");
      break;
    }
  }
  return found;
}

/** Everything wrong with a file, whatever the organisation has switched off. `depth` and `budget` are as the file it is inside has them. */
async function findings(bytes: Uint8Array, fileName: string, depth = 0, budget = { left: MAX_OBJECTS_READ }): Promise<Finding[]> {
  const ending = fileName.slice(fileName.lastIndexOf(".") + 1).trim().toLowerCase();
  if (!uploadKindOf(fileName)) return ["mismatch"];
  const unless = (ok: boolean): Finding[] => (ok ? [] : ["mismatch"]);
  switch (ending) {
    case "pdf":
      return inspectPdf(bytes);
    case "docx":
    case "xlsx":
    case "pptx":
    case "vsdx":
    case "odt":
    case "ods":
    case "odp":
      return inspectZip(bytes, ending, depth, budget);
    case "doc":
    case "xls":
    case "ppt":
    case "vsd":
    case "mpp":
    case "msg":
      return inspectOle(bytes, ending, depth, budget);
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
    case "tif":
    case "tiff":
      // Any picture under any picture's name: a PNG saved as .jpg is common and does no harm.
      return unless(
        startsWith(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) ||
          startsWith(bytes, 0xff, 0xd8, 0xff) ||
          /^GIF8[79]a/.test(head(bytes, 6)) ||
          (head(bytes, 4) === "RIFF" && latin1(bytes.subarray(8, 12)) === "WEBP") ||
          startsWith(bytes, 0x49, 0x49, 0x2a, 0x00) ||
          startsWith(bytes, 0x4d, 0x4d, 0x00, 0x2a),
      );
    case "rtf":
      if (!head(bytes, 5).startsWith("{\\rtf")) return ["mismatch"];
      // Embedded objects are how rich text has carried attacks; ordinary letters and reports have none.
      return [
        ...(find(bytes, ascii("\\objdata")) >= 0 || find(bytes, ascii("\\objemb")) >= 0 ? ["rtfObject" as const] : []),
        ...(rtfFetchesTemplate(bytes) || rtfFieldsFetch(bytes) ? ["template" as const] : []),
      ];
    case "drawio":
      return unless(looksLikeText(bytes) && /<mxfile|<mxGraphModel/.test(head(bytes)));
    case "eml":
      if (!looksLikeText(bytes) || !/^(From|Received|Return-Path|Delivered-To|MIME-Version|Date|Subject|Message-ID|To|X-[\w-]+):/im.test(head(bytes))) return ["mismatch"];
      return inspectMail(bytes, depth, budget);
    case "xml":
      if (!looksLikeText(bytes)) return ["mismatch"];
      // XML that says it is an Office document opens in Word or Excel.
      return inspectOfficeXml(bytes, depth, budget);
    case "csv":
    case "txt":
      // Excel opens these, and reads what it can run in them.
      return looksLikeText(bytes) ? sheetTextFindings(bytes) : ["mismatch"];
    default:
      // Text, CSV, Markdown, JSON and XML: anything, as long as it is text.
      return unless(looksLikeText(bytes));
  }
}

/**
 * A file that isn't the kind its name says, checked as the kind it starts like too. Word opens rich text or an
 * older document under any of its names, so with "contents" switched off the other checks still hold.
 */
async function asWhatItIs(bytes: Uint8Array, depth = 0, budget = { left: MAX_OBJECTS_READ }): Promise<Finding[]> {
  const kinds = [
    ...(head(bytes, 5).startsWith("{\\rtf") ? ["rtf"] : []),
    ...(find(bytes, PDF_START, 0, Math.min(bytes.length, 1024)) >= 0 ? ["pdf"] : []),
    ...(matchesAt(bytes, OLE, 0) ? ["doc"] : []),
    ...(matchesAt(bytes, PK_FILE, 0) ? ["docx", "xlsx", "pptx", "vsdx", "odt"] : []),
    ...(/<\?mso-application\b/i.test(textOf(bytes.subarray(0, 4096))) ? ["xml"] : []),
    // Excel reads text that starts "ID" as SYLK, whatever it is called.
    ...(/^(?:\u00ef\u00bb\u00bf)?ID/.test(head(bytes, 5)) ? ["csv"] : []),
  ];
  const found: Finding[] = [];
  for (const kind of kinds) {
    const own = await findings(bytes, `file.${kind}`, depth, budget);
    if (!own.includes("mismatch")) found.push(...own);
  }
  return found;
}

/**
 * Why this file can't be stored, or null when nothing the organisation checks
 * for is wrong with it. `fileName` says what kind it claims to be; `off` is
 * the checks switched off.
 */
export async function inspectFile(bytes: Uint8Array, fileName: string, off: readonly string[] = []): Promise<string | null> {
  const named = await findings(bytes, fileName);
  const found = named.includes("mismatch") ? [...named, ...(await asWhatItIs(bytes))] : named;
  const first = (Object.keys(REFUSED) as Finding[]).find((finding) => found.includes(finding) && !off.includes(CHECK_OF[finding]));
  return first ? REFUSED[first] : null;
}
