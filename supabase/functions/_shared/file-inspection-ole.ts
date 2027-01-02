// The older Office container (doc, xls, ppt, vsd, mpp, msg) and what its streams say.

import type { Finding } from "./file-inspection.ts";
import { inflate, latin1, matchesAt, MAX_OBJECT_READ, u16, u32, utf16 } from "./file-inspection-reading.ts";

// The header of the older Office container.
export const OLE = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

// How a macro project is named in the file's own directory, which is in
// two-byte characters. Every one has this stream, and ordinary writing never
// spells it.
export const VBA_PROJECT = utf16("_VBA_PROJECT");
// The storages and streams a macro project is kept in: Word's Macros, Excel's _VBA_PROJECT_CUR, and VBA inside either.
export const MACRO_ENTRY = /^(_VBA_PROJECT|_VBA_PROJECT_CUR|VBA|Macros)$/i;

// The older Office file is a small file system: sectors chained through a table, and a directory of
// storages (folders) and streams (files). It is read here so a check looks at what is really in the
// file, wherever its pieces lie, and not at whatever bytes happen to sit side by side.
const MAX_OLE_ENTRIES = 20_000;
// From here up a sector number means the end of a chain, or no sector.
const NO_SECTOR = 0xfffffffa;
const NOTHING = 0xffffffff;

export interface OleEntry {
  name: string;
  /** 1 a storage, 2 a stream, 5 the root; 0 an unused slot. */
  type: number;
  start: number;
  size: number;
  /** The storage it is in, as a place in `entries`; -1 for the root and for one nothing leads to. */
  parent: number;
}

interface Compound {
  entries: OleEntry[];
  /** A stream's bytes, up to `limit`, and whether that cut it short. Null when it can't be read. */
  read: (entry: OleEntry, limit: number) => { data: Uint8Array; cut: boolean } | null;
}

/** The older Office container opened: its directory, and a way to read a stream. Null when it can't be read. */
export function compound(bytes: Uint8Array): Compound | null {
  if (bytes.length < 512 || !matchesAt(bytes, OLE, 0)) return null;
  const sectorSize = 1 << u16(bytes, 30);
  if ((sectorSize !== 512 && sectorSize !== 4096) || u16(bytes, 32) !== 6) return null;
  const sectors = Math.ceil(bytes.length / sectorSize);
  const sectorAt = (sector: number) => (sector + 1) * sectorSize;

  // Where the table of chains is kept: the first 109 sectors of it are named in the header, the rest in a chain of their own.
  const tables: number[] = [];
  for (let i = 0; i < 109; i++) tables.push(u32(bytes, 76 + 4 * i));
  for (let more = u32(bytes, 68), n = 0; more < NO_SECTOR; n++) {
    const at = sectorAt(more);
    if (n > sectors || at + sectorSize > bytes.length) return null;
    for (let i = 0; i < sectorSize / 4 - 1; i++) tables.push(u32(bytes, at + 4 * i));
    more = u32(bytes, at + sectorSize - 4);
  }
  const next = (sector: number): number => {
    const table = tables[Math.floor(sector / (sectorSize / 4))];
    if (table === undefined || table >= NO_SECTOR) return NOTHING;
    const at = sectorAt(table) + 4 * (sector % (sectorSize / 4));
    return at + 4 <= bytes.length ? u32(bytes, at) : NOTHING;
  };
  /** The sectors of a chain, in order, up to `most` of them. Null when it leads outside the file or back on itself. */
  const chain = (start: number, most: number): number[] | null => {
    const list: number[] = [];
    // A chain that comes round to a sector again would repeat it for ever: a tiny file read as a huge one.
    const seen = new Set<number>();
    for (let sector = start; sector < NO_SECTOR && list.length < most; sector = next(sector)) {
      if (sectorAt(sector) >= bytes.length || seen.has(sector)) return null;
      seen.add(sector);
      list.push(sector);
    }
    return list;
  };
  const gather = (list: readonly number[], size: number): Uint8Array => {
    const out = new Uint8Array(size);
    for (let i = 0; i * sectorSize < size && i < list.length; i++) {
      out.set(bytes.subarray(sectorAt(list[i]), sectorAt(list[i]) + Math.min(sectorSize, size - i * sectorSize)), i * sectorSize);
    }
    return out;
  };

  const mostEntries = Math.ceil((MAX_OLE_ENTRIES * 128) / sectorSize);
  const listed = chain(u32(bytes, 48), Math.min(sectors, mostEntries) + 1);
  if (!listed || listed.length === 0 || listed.length > Math.min(sectors, mostEntries)) return null;
  const directory = gather(listed, listed.length * sectorSize);
  const entries: OleEntry[] = [];
  const links: { left: number; right: number; child: number }[] = [];
  for (let at = 0; at + 128 <= directory.length; at += 128) {
    const length = Math.min(64, u16(directory, at + 64));
    entries.push({
      name: new TextDecoder("utf-16le").decode(directory.subarray(at, at + Math.max(0, length - 2))),
      type: directory[at + 66],
      start: u32(directory, at + 116),
      // The larger sectors come with sizes past 4 GB, which no upload is.
      size: sectorSize === 4096 && u32(directory, at + 124) !== 0 ? Number.MAX_SAFE_INTEGER : u32(directory, at + 120),
      parent: -1,
    });
    links.push({ left: u32(directory, at + 68), right: u32(directory, at + 72), child: u32(directory, at + 76) });
  }
  if (entries[0]?.type !== 5) return null;
  // Which storage each entry is in: a storage names one child, and the rest hang off it to the left and right.
  const placed = new Set<number>([0]);
  const todo: [number, number][] = [[links[0].child, 0]];
  while (todo.length > 0) {
    const [id, parent] = todo.pop()!;
    if (id >= entries.length || placed.has(id)) continue;
    placed.add(id);
    entries[id].parent = parent;
    todo.push([links[id].left, parent], [links[id].right, parent], [links[id].child, id]);
  }

  // Small streams are packed together into one stream of their own, in pieces of 64 bytes.
  const cutoff = u32(bytes, 56);
  const smallChains = chain(u32(bytes, 60), sectors);
  if (!smallChains) return null;
  const smallTable = gather(smallChains, smallChains.length * sectorSize);
  let small: Uint8Array | null | undefined;
  const smallStream = (): Uint8Array | null => {
    if (small === undefined) {
      const list = chain(entries[0].start, sectors);
      small = list ? gather(list, Math.min(entries[0].size, list.length * sectorSize)) : null;
    }
    return small;
  };

  const read = (entry: OleEntry, limit: number): { data: Uint8Array; cut: boolean } | null => {
    if (entry.type !== 2) return null;
    const size = Math.min(entry.size, limit);
    const cut = entry.size > limit;
    if (entry.size >= cutoff) {
      const list = chain(entry.start, Math.ceil(size / sectorSize));
      return list && list.length * sectorSize >= size ? { data: gather(list, size), cut } : null;
    }
    const packed = smallStream();
    // A small stream can't be larger than the area it is packed in, nor come back to a piece it has had.
    if (!packed || size > packed.length) return null;
    const out = new Uint8Array(size);
    const seen = new Set<number>();
    for (let piece = entry.start, at = 0; at < size; at += 64) {
      if (piece >= NO_SECTOR || piece * 64 >= packed.length || piece * 4 + 4 > smallTable.length || seen.has(piece)) return null;
      seen.add(piece);
      out.set(packed.subarray(piece * 64, piece * 64 + Math.min(64, size - at)), at);
      piece = u32(smallTable, piece * 4);
    }
    return { data: out, cut };
  };
  return { entries, read };
}

/** What a workbook's own records say is wrong with it: one of Excel's older macro sheets, a macro module, or a password. */
export function workbookFindings(book: Uint8Array): Finding[] {
  const found: Finding[] = [];
  // Records one after another: a kind, a length, then that many bytes.
  for (let at = 0; at + 4 <= book.length; at += 4 + u16(book, at + 2)) {
    const kind = u16(book, at);
    // Locked with a password (Excel's own unspoken one included): its sheets can't be told apart, so it can't be checked.
    if (kind === 0x002f) return ["locked"];
    // The list of sheets says what each is, and each sheet says it again where it starts: 1 or 0x40 a macro sheet, 6 a macro module.
    const sheet = kind === 0x0085 ? book[at + 9] : kind === 0x0809 ? u16(book, at + 6) : 0;
    if ((kind === 0x0085 && (sheet === 1 || sheet === 6)) || (kind === 0x0809 && (sheet === 0x0040 || sheet === 0x0006))) found.push("macros");
    // A link to another workbook names its sheets; one that names none is a DDE or OLE link, which starts another
    // program for its data (0x0401 instead of a length is the workbook itself, 0x3A01 an add-in's functions).
    if (kind === 0x01ae && at + 8 <= book.length) {
      const chars = u16(book, at + 6);
      if (u16(book, at + 4) === 0 && chars !== 0x0401 && chars !== 0x3a01) found.push("template");
    }
    // A name a link brings in. Its flags say it is a DDE item kept up to date or as a picture, or an OLE object
    // or link, all of which start another program; any other name has them clear. Older workbooks have no link
    // records, only these.
    if (kind === 0x0023 && at + 6 <= book.length && (u16(book, at + 4) & 0x001e) !== 0) found.push("template");
  }
  return found;
}

/**
 * Where a presentation's own index says its records are: Current User names the last edit, each edit names its
 * directory of records and the edit before it. Read as well as every offset, as an object it points to may have
 * a record head PowerPoint takes and the scan below does not.
 */
function persistOffsets(deck: Uint8Array, currentUser: Uint8Array | null): number[] {
  if (!currentUser || currentUser.length < 20 || u16(currentUser, 2) !== 0x0ff6) return [];
  const offsets: number[] = [];
  const edits = new Set<number>();
  const directories = new Set<number>();
  // Each edit and each directory read once, so a chain that comes round again, or many edits naming one
  // directory, can't take long.
  for (let edit = u32(currentUser, 16); edit + 24 <= deck.length && u16(deck, edit + 2) === 0x0ff5 && !edits.has(edit); edit = u32(deck, edit + 16)) {
    edits.add(edit);
    const directory = u32(deck, edit + 20);
    if (directories.has(directory) || directory + 8 > deck.length || u16(deck, directory + 2) !== 0x1772) continue;
    directories.add(directory);
    const end = Math.min(deck.length, directory + 8 + u32(deck, directory + 4));
    // Each entry: a first record number and how many follow (the top 12 bits), then each one's offset.
    for (let at = directory + 8; at + 4 <= end; ) {
      const count = u32(deck, at) >>> 20;
      at += 4;
      for (let i = 0; i < count && at + 4 <= end; i++, at += 4) offsets.push(u32(deck, at));
    }
  }
  return offsets;
}

/** The objects a presentation carries inside its main stream, each unpacked. Null for one that can't be opened. */
export async function presentationObjects(deck: Uint8Array, currentUser: Uint8Array | null, budget: { left: number }): Promise<(Uint8Array | null)[]> {
  // PowerPoint goes to each object by where it starts, as its directory of objects says, not by walking from one
  // record to the next, so one tucked inside another record's bytes is still opened. Every place that starts like
  // an object's record (a version of 0, a kind of 0x1011, packed or not) is read, and so is every place the
  // directory names that holds that kind with any other head.
  const starts = new Map<number, boolean>();
  for (let at = deck.indexOf(0x11, 2); at >= 2; at = deck.indexOf(0x11, at + 1)) {
    const first = u16(deck, at - 2);
    if (deck[at + 1] === 0x10 && at + 6 <= deck.length && (first === 0x0000 || first === 0x0010)) starts.set(at - 2, false);
  }
  for (const start of persistOffsets(deck, currentUser)) {
    if (start + 8 <= deck.length && u16(deck, start + 2) === 0x1011 && !starts.has(start)) starts.set(start, true);
  }
  const objects: (Uint8Array | null)[] = [];
  for (const [start, indexed] of [...starts].sort((a, b) => a[0] - b[0])) {
    const first = u16(deck, start);
    const body = deck.subarray(start + 8, Math.min(deck.length, start + 8 + u32(deck, start + 4)));
    const limit = Math.min(MAX_OBJECT_READ, budget.left);
    if (limit <= 0) {
      objects.push(null);
      break;
    }
    // Packed when its first number says so: then four bytes of length, and the object deflated. A head the scan
    // doesn't know is read both ways, as which PowerPoint takes isn't written down.
    const packed = first === 0x0000 ? null : await inflate(body.subarray(4), "deflate", limit);
    const plain = first === 0x0010 ? null : body.subarray(0, limit);
    // Each costs something, so a deck of many can't be tried for free; one stopped at the limit wasn't read whole.
    budget.left -= Math.max(1024, (first === 0x0000 ? 0 : (packed?.length ?? body.length)) + (plain?.length ?? 0));
    if (first === 0x0010 || (indexed && packed)) objects.push(packed && packed.length < limit ? packed : null);
    if (plain) objects.push(plain.length < limit ? plain : null);
  }
  return objects;
}

/**
 * A file wrapped by Packager, which Office shows as an icon to double-click: a size, its label, where it came
 * from, a temporary path and then its bytes. Null when the stream isn't laid out so (an older OLE object's own data).
 */
export function packagedFile(native: Uint8Array): { name: string; data: Uint8Array } | null {
  let at = 6;
  const text = (): string | null => {
    const end = native.indexOf(0, at);
    if (end < 0 || end - at > 4096) return null;
    const value = latin1(native.subarray(at, end));
    at = end + 1;
    return value;
  };
  const label = text();
  const path = text();
  if (label === null || path === null || at + 8 > native.length) return null;
  at += 4 + 4 + u32(native, at + 4);
  if (at + 4 > native.length) return null;
  const size = u32(native, at);
  if (at + 4 + size > native.length) return null;
  return { name: label || path.slice(path.lastIndexOf("\\") + 1), data: native.subarray(at + 4, at + 4 + size) };
}
