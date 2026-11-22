import { describe, expect, it } from 'vitest'
import { UPLOAD_CHECKS as CLIENT_CHECKS } from '../../src/lib/upload-checks'
import { inspectFile, parseChecksOff, REFUSED, UPLOAD_CHECKS } from '../../supabase/functions/_shared/file-inspection.ts'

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
const pdf = (body: string) => text(`%PDF-1.7\n${body}\n%%EOF`)

describe('a file has to be what its name says', () => {
  it('takes real files of each kind', async () => {
    expect(await inspectFile(pdf('1 0 obj\n<< /Type /Catalog /OpenAction [3 0 R /Fit] >>\nendobj'), 'a.pdf')).toBeNull()
    expect(await inspectFile(await zip(DOCX), 'a.docx')).toBeNull()
    expect(await inspectFile(await zip({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '<x/>' }), 'a.odt')).toBeNull()
    expect(await inspectFile(join(OLE_HEADER, text('plain old document')), 'a.doc')).toBeNull()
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
    expect(await inspectFile(join(OLE_HEADER, text('....'), utf16('_VBA_PROJECT')), 'a.xls')).toBe(REFUSED.macros)
    expect(await inspectFile(await zip({ mimetype: 'x', 'content.xml': '', 'Basic/Standard/Module1.xml': '' }), 'a.ods')).toBe(REFUSED.macros)
  })

  it('does not mistake a document that only talks about macros', async () => {
    expect(await inspectFile(join(OLE_HEADER, utf16('How to record Macros in Word')), 'a.doc')).toBeNull()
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

  it('sees through a name written in escapes', async () => {
    expect(await inspectFile(pdf('2 0 obj\n<< /S /J#61vaScript >>\nendobj'), 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('finds a script hidden in packed objects', async () => {
    const packed = await pack('5 0 << /S /JavaScript /JS (x) >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\n'), packed, text('\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('takes packed objects with nothing wrong in them', async () => {
    const packed = await pack('5 0 << /Type /Page /Parent 2 0 R >>', 'deflate')
    const file = join(text('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode >>\nstream\r\n'), packed, text('\r\nendstream\nendobj\n%%EOF'))
    expect(await inspectFile(file, 'a.pdf')).toBeNull()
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
  const lockedDocx = join(OLE_HEADER, text('....'), utf16('EncryptedPackage'))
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

  it('is described in the setting, check for check', () => {
    expect(CLIENT_CHECKS.map((check) => check.key)).toEqual([...UPLOAD_CHECKS])
  })
})
