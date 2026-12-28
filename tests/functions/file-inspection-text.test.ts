import { describe, expect, it } from 'vitest'
import { inspectFile, REFUSED } from '../../supabase/functions/_shared/file-inspection.ts'

// PDFs, rich text and emails: the checks that read text a reader decodes first.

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
const squeeze = async (data: Uint8Array | string, format: 'deflate' | 'deflate-raw' = 'deflate') =>
  new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream(format))).arrayBuffer())

/** A PDF whose one stream holds packed objects, with the dictionary and data given. */
const objectStream = (dictionary: string, data: Uint8Array, before = '') =>
  join(text(`%PDF-1.7\n${before}4 0 obj\n<< /Type /ObjStm /N 1 /First 4 ${dictionary} >>\nstream\n`), data, text('\nendstream\nendobj\n%%EOF'))
const SCRIPT = '5 0 << /S /JavaScript /JS (x) >>'
const PAGE = '5 0 << /Type /Page /Parent 2 0 R >>'

/** A small zip of stored files. */
function zip(files: Record<string, string>): Uint8Array {
  const local: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const header = join(text('PK\x03\x04'), le(20, 2), le(0, 2), le(0, 2), le(0, 8), le(content.length, 4), le(content.length, 4), le(name.length, 2), le(0, 2), text(name))
    local.push(header, text(content))
    directory.push(join(text('PK\x01\x02'), le(20, 2), le(20, 2), le(0, 2), le(0, 2), le(0, 8), le(content.length, 4), le(content.length, 4), le(name.length, 2), le(0, 12), le(offset, 4), text(name)))
    offset += header.length + content.length
  }
  const dir = join(...directory)
  const count = Object.keys(files).length
  return join(...local, dir, text('PK\x05\x06'), le(0, 4), le(count, 2), le(count, 2), le(dir.length, 4), le(offset, 4), le(0, 2))
}

describe('a crafted file does not tie up the check', () => {
  it('reads a PDF of many tiny strings quickly', async () => {
    const file = text(`%PDF-1.4\n${'()'.repeat(1_000_000)}`)
    expect(await inspectFile(file, 'a.pdf')).toBeNull()
  }, 5000)

  it('reads rich text of many unclosed templates and fields quickly', async () => {
    expect(await inspectFile(text(`{\\rtf1 ${'{\\*\\template '.repeat(200_000)}`), 'a.rtf')).toBeNull()
    // Each field's name is the next field, which can't be known before Word works it out, so it is refused.
    expect(await inspectFile(text(`{\\rtf1 ${'{\\*\\fldinst '.repeat(200_000)}`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text(`{\\rtf1 ${'{\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}'.repeat(100_000)}}`), 'a.rtf')).toBeNull()
  }, 5000)
})

describe('packed PDF objects are read as a reader reads them', () => {
  /** Deflated data that starts with a stored piece saying "endstream", the objects packed after it. */
  async function endstreamInside(objects: string) {
    const stored = text('% \nendstream\n')
    const rest = await squeeze(objects, 'deflate-raw')
    const all = join(stored, text(objects))
    let a = 1
    let b = 0
    for (const byte of all) {
      a = (a + byte) % 65521
      b = (b + a) % 65521
    }
    const sum = (((b << 16) | a) >>> 0)
    return join(Uint8Array.from([0x78, 0x01, 0x00]), le(stored.length, 2), le(~stored.length & 0xffff, 2), stored, rest, Uint8Array.from([sum >>> 24, (sum >>> 16) & 0xff, (sum >>> 8) & 0xff, sum & 0xff]))
  }

  it('goes by /Length, so the word endstream inside packed data hides nothing', async () => {
    const data = await endstreamInside(SCRIPT)
    expect(await inspectFile(objectStream(`/Filter /FlateDecode /Length ${data.length}`, data), 'a.pdf')).toBe(REFUSED.pdfActive)
    // Its length kept elsewhere: the data is cut at the word, can't be unpacked whole, and isn't passed.
    expect(await inspectFile(objectStream('/Filter /FlateDecode /Length 9 0 R', data), 'a.pdf')).toBe(REFUSED.unreadable)
    const clean = await endstreamInside(PAGE)
    expect(await inspectFile(objectStream(`/Filter /FlateDecode /Length ${clean.length}`, clean), 'a.pdf')).toBeNull()
  })

  it('takes packed objects whose /Length is right', async () => {
    const data = await squeeze(PAGE)
    expect(await inspectFile(objectStream(`/Filter /FlateDecode /Length ${data.length}`, data), 'a.pdf')).toBeNull()
  })

  it('unpacks a chain of FlateDecode, its short name too', async () => {
    const twice = await squeeze(await squeeze(SCRIPT))
    expect(await inspectFile(objectStream('/Filter [/FlateDecode /FlateDecode]', twice), 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(objectStream('/Filter [/FlateDecode /Fl]', await squeeze(await squeeze(PAGE))), 'a.pdf')).toBeNull()
    expect(await inspectFile(objectStream('/Filter /Fl', await squeeze(SCRIPT)), 'a.pdf')).toBe(REFUSED.pdfActive)
  })

  it('refuses packed objects behind a filter it does not undo', async () => {
    const hex = [...text(SCRIPT)].map((b) => b.toString(16).padStart(2, '0')).join('')
    expect(await inspectFile(objectStream('/Filter [/FlateDecode /ASCIIHexDecode]', await squeeze(hex)), 'a.pdf')).toBe(REFUSED.unreadable)
    expect(await inspectFile(objectStream('/Filter /ASCIIHexDecode', text(hex)), 'a.pdf')).toBe(REFUSED.unreadable)
    expect(await inspectFile(objectStream('/Filter 9 0 R', await squeeze(SCRIPT)), 'a.pdf')).toBe(REFUSED.unreadable)
    expect(await inspectFile(objectStream('/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 5 >>', await squeeze(SCRIPT)), 'a.pdf')).toBe(REFUSED.unreadable)
  })

  it('is not misled by another /Filter before the stream', async () => {
    const hex = [...text(SCRIPT)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const decoy = '3 0 obj\n<< /Filter /FlateDecode >>\nendobj\n'
    expect(await inspectFile(objectStream('/Filter [/Fl#61teDecode /AHx]', await squeeze(hex), decoy), 'a.pdf')).toBe(REFUSED.unreadable)
    // A signature's /Filter is not a stream's: the objects after it are read as usual.
    const signature = '3 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached >>\nendobj\n'
    expect(await inspectFile(objectStream('/Filter /FlateDecode', await squeeze(PAGE), signature), 'a.pdf')).toBeNull()
    expect(await inspectFile(objectStream('/Filter /FlateDecode', await squeeze(SCRIPT), signature), 'a.pdf')).toBe(REFUSED.pdfActive)
  })
})

describe('rich text fields are read as Word reads them', () => {
  const rtf = (instruction: string) => text(`{\\rtf1{\\field{\\*\\fldinst ${instruction}}{\\fldrslt}}}`)
  const unc = String.raw`\\\\\\\\server\\\\share\\\\x.png`

  it('refuses a picture on another computer however its address is written', async () => {
    expect(await inspectFile(rtf(String.raw`INCLUDEPICTURE \'22file://attacker-host/s/x.png\'22 \\d`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDEPICTURE ${unc} \\\\d`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(String.raw`INCLUDEPICTURE "\u92?\u92?server\u92?x.png"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(String.raw`INCLUDEPICTURE "\'5c\'5cserver\'5cx.png"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDEPICTURE "x.png" "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
  })

  it('refuses one whose field name is split, escaped, in small letters or inside another field', async () => {
    expect(await inspectFile(rtf(`{INCLUDE}{\\rtlch PICTURE "${unc}"}`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDE\\insrsid123 PICTURE "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDEPICTUR\\'45 "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`includepicture "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`IF 1 = 1 {\\field{\\*\\fldinst INCLUDEPICTURE "${unc}"}} "x"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`\\bin1 } INCLUDEPICTURE "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
  })

  it('takes pictures on the author\'s own disk or the web, and links to click', async () => {
    expect(await inspectFile(rtf(String.raw`INCLUDEPICTURE "C:\\\\Users\\\\me\\\\x.png" \\d`), 'a.rtf')).toBeNull()
    expect(await inspectFile(rtf('INCLUDEPICTURE "https://example.com/logo.png"'), 'a.rtf')).toBeNull()
    expect(await inspectFile(rtf(`HYPERLINK "${unc}"`), 'a.rtf')).toBeNull()
    expect(await inspectFile(rtf('PAGE \\\\* MERGEFORMAT'), 'a.rtf')).toBeNull()
  })

  it('refuses DDE, and linked or included documents from elsewhere', async () => {
    expect(await inspectFile(rtf(String.raw`DDEAUTO c:\\\\windows\\\\system32\\\\cmd.exe "/c calc"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf('dde Excel "Sheet1" "R1C1"'), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`LINK Excel.Sheet.12 "${unc}" "Sheet1!R1C1" \\\\a \\\\p`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDETEXT "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf('INCLUDETEXT "https://evil.example/t.docx"'), 'a.rtf')).toBe(REFUSED.template)
    // A linked workbook on the author's own disk is ordinary.
    expect(await inspectFile(rtf(String.raw`LINK Excel.Sheet.12 "C:\\\\Docs\\\\book.xlsx" "Sheet1!R1C1" \\a \\p`), 'a.rtf')).toBeNull()
  })

  it('refuses a template whose address is in \\u escapes or split into groups', async () => {
    expect(await inspectFile(text(String.raw`{\rtf1{\*\template \u92?\u92?server\u92?share\u92?t.dotm}Hello}`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text(String.raw`{\rtf1{\*\template {\\}{\\}server\\share\\t.dotm}Hello}`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text(String.raw`{\rtf1{\*\template {\uc0\u104}ttp://evil.example/t.dotm}Hello}`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(text(String.raw`{\rtf1{\*\template C:\\Users\\me\\{Templates}\\Letter.dotx}Hello}`), 'a.rtf')).toBeNull()
  })
})

describe('an email\'s attachments are found however they are written', () => {
  const mail = (body: string, head = '') => text(`From: a@example.com\r\nSubject: Scope\r\n${head}\r\n${body}`)
  const part = (head: string, body: string) =>
    mail(`--b\r\n${head}\r\n\r\n${body}\r\n--b--\r\n`, 'Content-Type: multipart/mixed; boundary=b\r\n')

  it('refuses a program written into the text as uuencode or yEnc', async () => {
    expect(await inspectFile(mail('Here it is.\r\n\r\nbegin 644 Invoice.exe\r\nM35H\r\n`\r\nend\r\n'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(mail('=ybegin line=128 size=4 name=Invoice.scr\r\nabcd\r\n=yend size=4\r\n'), 'a.eml')).toBe(REFUSED.program)
    const split = 'Content-Type: text/plain\r\nContent-Transfer-Encoding: quoted-printable'
    expect(await inspectFile(part(split, 'begin 644 Invoice.ex=\r\ne\r\nM35H\r\nend'), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(part('Content-Type: text/plain\r\nContent-Transfer-Encoding: base64', btoa('begin 644 run.vbs\r\nend\r\n')), 'a.eml')).toBe(REFUSED.program)
  })

  it('refuses BinHex, which keeps its file\'s name out of sight', async () => {
    expect(await inspectFile(mail('(This file must be converted with BinHex 4.0)\r\n:!!!!\r\n'), 'a.eml')).toBe(REFUSED.unreadable)
  })

  it('takes ordinary text, and files written in that are not programs', async () => {
    expect(await inspectFile(mail('We should begin 644 days from now.\r\n'), 'a.eml')).toBeNull()
    expect(await inspectFile(mail('begin 644 notes.txt\r\nM35H\r\nend\r\n'), 'a.eml')).toBeNull()
    // A picture's bytes are not read as text.
    expect(await inspectFile(part('Content-Type: image/png\r\nContent-Transfer-Encoding: base64', btoa('begin 644 a.exe\r\n')), 'a.eml')).toBeNull()
  })

  /** Outlook's winmail.dat: its signature, then each attribute as level, id, length, value and checksum. */
  const tnef = (...attributes: [number, Uint8Array][]) =>
    join(le(0x223e9f78, 4), le(0, 2), ...attributes.map(([id, value]) => join(Uint8Array.of(2), le(id, 4), le(value.length, 4), value, le(0, 2))))
  const winmail = (data: Uint8Array) =>
    part('Content-Type: application/ms-tnef; name="winmail.dat"\r\nContent-Transfer-Encoding: base64', btoa(String.fromCharCode(...data)))
  const utf16 = (s: string) => Uint8Array.from([...s].flatMap((c) => [c.charCodeAt(0), 0]))

  it('refuses a program carried in winmail.dat', async () => {
    expect(await inspectFile(winmail(tnef([0x00018010, text('Invoice.scr\0')])), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(winmail(tnef([0x00018010, text('Invoice.exe')])), 'a.eml')).toBe(REFUSED.program)
    const properties = join(le(1, 4), le(0x3707001f, 4), le(1, 4), le(24, 4), utf16('Invoice.exe\0'))
    expect(await inspectFile(winmail(tnef([0x00018010, text('Invoice.txt\0')], [0x00069005, properties])), 'a.eml')).toBe(REFUSED.program)
  })

  it('takes winmail.dat with ordinary files in it', async () => {
    const properties = join(le(1, 4), le(0x3707001f, 4), le(1, 4), le(24, 4), utf16('Report.pdf\0\0'))
    expect(await inspectFile(winmail(tnef([0x00018010, text('Report.pdf\0')], [0x00069005, properties])), 'a.eml')).toBeNull()
  })
})

describe('a disguised file is still checked when "contents" is off', () => {
  it('reads rich text named .doc as rich text', async () => {
    const object = text('{\\rtf1{\\object\\objemb{\\*\\objdata 0105000002}}}')
    expect(await inspectFile(object, 'invoice.doc')).toBe(REFUSED.mismatch)
    expect(await inspectFile(object, 'invoice.doc', ['contents'])).toBe(REFUSED.rtfObject)
    expect(await inspectFile(object, 'invoice.docx', ['contents'])).toBe(REFUSED.rtfObject)
    expect(await inspectFile(text(`{\\rtf1{\\field{\\*\\fldinst DDEAUTO cmd "/c calc"}}}`), 'a.doc', ['contents'])).toBe(REFUSED.template)
    expect(await inspectFile(text('{\\rtf1 Hello}'), 'a.doc', ['contents'])).toBeNull()
  })

  it('reads a Word file named as something else as a Word file', async () => {
    const macros = zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>', 'word/vbaProject.bin': 'x' })
    expect(await inspectFile(macros, 'a.pdf')).toBe(REFUSED.mismatch)
    expect(await inspectFile(macros, 'a.pdf', ['contents'])).toBe(REFUSED.macros)
    expect(await inspectFile(macros, 'a.xlsx', ['contents'])).toBe(REFUSED.macros)
    expect(await inspectFile(zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>' }), 'a.xlsx', ['contents'])).toBeNull()
  })

  it('reads a PDF named as something else as a PDF', async () => {
    const script = text('%PDF-1.7\n2 0 obj\n<< /S /JavaScript /JS (x) >>\nendobj\n%%EOF')
    expect(await inspectFile(script, 'a.docx', ['contents'])).toBe(REFUSED.pdfActive)
  })
})

describe('PDF objects a reader finds however they are written', () => {
  it('refuses packed objects that unpack past what is read, rather than reading only the start', async () => {
    const huge = await squeeze(`${' '.repeat(64 * 1024 * 1024 + 16)}${SCRIPT}`)
    expect(await inspectFile(objectStream('/Filter /FlateDecode', huge), 'a.pdf')).toBe(REFUSED.unreadable)
  }, 30000)

  it('reads objects hidden in a stream whatever spaces, line breaks or comments sit before "obj"', async () => {
    const image = (data: string) => text(`%PDF-1.7\n3 0 obj\n<< /Type /XObject /Subtype /Image /Length ${data.length} >>\nstream\n${data}\nendstream\nendobj\n%%EOF`)
    expect(await inspectFile(image('5 0\r\nobj << /S /JavaScript /JS (x) >>'), 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(image('5 0   obj << /S /JavaScript /JS (x) >>'), 'a.pdf')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(image('5 0 % note\nobj << /S /Launch /F (cmd.exe) >>'), 'a.pdf')).toBe(REFUSED.pdfActive)
    // Picture bytes that only happen to spell obj are still a picture's.
    expect(await inspectFile(image('\x01\x02obj /JS \x03'), 'a.pdf')).toBeNull()
  })

  it('reads a crafted run of /Filter[ quickly', async () => {
    const started = Date.now()
    const file = objectStream('/Filter /FlateDecode', await squeeze(PAGE), `1 0 obj\n<< ${'/Filter['.repeat(300_000)} >>\nendobj\n`)
    expect(await inspectFile(file, 'a.pdf')).toBe(REFUSED.unreadable)
    expect(Date.now() - started).toBeLessThan(3000)
  })
})

describe('rich text fields that another field fills in', () => {
  const rtf = (instruction: string) => text(`{\\rtf1{\\field{\\*\\fldinst ${instruction}}{\\fldrslt}}}`)
  const inner = (instruction: string) => `{\\field{\\*\\fldinst ${instruction}}{\\fldrslt}}`
  const unc = String.raw`\\\\\\\\server\\\\share\\\\x.png`

  it('refuses a fetching field whose address another field makes', async () => {
    expect(await inspectFile(rtf(`INCLUDEPICTURE "${inner(`QUOTE "${unc}"`)}" \\\\d`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDETEXT "${inner('REF Address')}"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDEPICTURE "${inner('DOCPROPERTY Picture')}"`), 'a.rtf')).toBe(REFUSED.template)
  })

  it('gives the text after a field inside back to the field it is in', async () => {
    expect(await inspectFile(rtf(`INCLUDEPICTURE ${inner('QUOTE ""')}"${unc}"`), 'a.rtf')).toBe(REFUSED.template)
  })

  it('refuses a field whose name another field makes', async () => {
    expect(await inspectFile(rtf(`${inner('QUOTE "DDEAUTO"')} cmd "/c calc"`), 'a.rtf')).toBe(REFUSED.template)
    expect(await inspectFile(rtf(`INCLUDE${inner('QUOTE "PICTURE"')} "${unc}"`), 'a.rtf')).toBe(REFUSED.template)
  })

  it('takes ordinary fields inside fields', async () => {
    expect(await inspectFile(rtf(`IF ${inner('PAGE')} = 1 "first" "other"`), 'a.rtf')).toBeNull()
    expect(await inspectFile(rtf(`HYPERLINK "${inner('REF Address')}"`), 'a.rtf')).toBeNull()
  })
})

describe('an email\'s attachments are opened and checked', () => {
  const b64 = (bytes: Uint8Array) => (btoa(String.fromCharCode(...bytes)).match(/.{1,76}/g) ?? []).join('\r\n')
  const attached = (name: string, data: Uint8Array) => text(
    `From: a@example.com\r\nSubject: Scope\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nSee attached.\r\n` +
    `--b\r\nContent-Type: application/octet-stream; name="${name}"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${name}"\r\n\r\n${b64(data)}\r\n--b--\r\n`)
  const xlsm = zip({ '[Content_Types].xml': '<Types/>', 'xl/workbook.xml': '<workbook/>', 'xl/vbaProject.bin': 'x' })

  it('refuses a macro-enabled Office file by its name or by what is in it', async () => {
    expect(await inspectFile(attached('Contract.docm', text('anything')), 'a.eml')).toBe(REFUSED.macros)
    expect(await inspectFile(attached('Figures.xlsx', xlsm), 'a.eml')).toBe(REFUSED.macros)
  })

  it('refuses a PDF that runs a script, and a zip with a program in it', async () => {
    expect(await inspectFile(attached('Report.pdf', text('%PDF-1.7\n2 0 obj\n<< /S /JavaScript /JS (x) >>\nendobj')), 'a.eml')).toBe(REFUSED.pdfActive)
    expect(await inspectFile(attached('files.zip', zip({ 'tools/update.exe': 'MZ' })), 'a.eml')).toBe(REFUSED.program)
    expect(await inspectFile(attached('Figures.csv', text("a,=cmd|' /C calc'!A0\r\n")), 'a.eml')).toBe(REFUSED.template)
  })

  it('takes ordinary attachments', async () => {
    expect(await inspectFile(attached('Report.pdf', text('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj')), 'a.eml')).toBeNull()
    expect(await inspectFile(attached('Figures.xlsx', zip({ '[Content_Types].xml': '<Types/>', 'xl/workbook.xml': '<workbook/>' })), 'a.eml')).toBeNull()
    expect(await inspectFile(attached('photo.png', Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0)), 'a.eml')).toBeNull()
  })
})

describe('text a spreadsheet opens', () => {
  const sylk = 'ID;PWXL;N;E\r\nO;E\r\nNN;NAuto_open;ER101C1\r\nC;X1;Y101;K0;EEXEC("calc")\r\nC;X1;Y102;K0;EHALT()\r\nE\r\n'

  it('refuses SYLK, which can carry Excel 4.0 macros, whatever it is named', async () => {
    expect(await inspectFile(text(sylk), 'figures.csv')).toBe(REFUSED.macros)
    expect(await inspectFile(text(sylk), 'figures.txt')).toBe(REFUSED.macros)
    expect(await inspectFile(text(sylk), 'figures.xls', ['contents'])).toBe(REFUSED.macros)
  })

  it('refuses a DDE formula', async () => {
    expect(await inspectFile(text("name,value\r\nAcme,=cmd|' /C calc'!A0\r\n"), 'a.csv')).toBe(REFUSED.template)
    expect(await inspectFile(text("name;value\r\nAcme;\"@MSEXCEL|'\\..\\..\\Windows\\System32\\cmd.exe /c calc'!''\"\r\n"), 'a.csv')).toBe(REFUSED.template)
  })

  it('takes ordinary CSV, one starting with an ID column too', async () => {
    expect(await inspectFile(text('ID,Name,Amount\r\n1,Acme,-5\r\n2,Beta|Gamma,10!\r\n'), 'a.csv')).toBeNull()
    expect(await inspectFile(text('Notes - see Beta | Gamma!\r\n'), 'a.txt')).toBeNull()
    expect(await inspectFile(text('ID;Name;Amount\r\n1;Acme;5\r\n'), 'a.csv')).toBeNull()
  })
})
