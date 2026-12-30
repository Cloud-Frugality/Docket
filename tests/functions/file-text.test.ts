import { describe, expect, it } from 'vitest'
import { deflateRawSync, deflateSync } from 'node:zlib'
import { emailText, endingOf, fileText, MAX_PDF_STREAM, MAX_UNPACKED, PDF_LOCKED, PDF_PACKED, PDF_TOO_BIG, pdfRefusal, upTo, withoutPictureFilters } from '../../supabase/functions/_shared/file-text.ts'

/** A small zip of the parts given, each packed as Office packs them (deflate) unless `stored`. */
function zip(parts: Record<string, string>, stored = false): Uint8Array {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of Object.entries(parts)) {
    const raw = Buffer.from(text, 'utf8')
    const data = stored ? raw : deflateRawSync(raw)
    const nameBytes = Buffer.from(name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(stored ? 0 : 8, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(raw.length, 24)
    entry.writeUInt16LE(nameBytes.length, 28)
    entry.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, data)
    central.push(entry, nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(parts).length, 8)
  end.writeUInt16LE(Object.keys(parts).length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...locals, directory, end]))
}

const text = (value: string) => new TextEncoder().encode(value)

describe('endingOf', () => {
  it('reads the end of a name in lower case', () => {
    expect(endingOf('Plan.DOCX')).toBe('docx')
    expect(endingOf('notes')).toBe('')
  })
})

describe('fileText', () => {
  it('gives plain text as it is', async () => {
    expect(await fileText(text('a,b\n1,2'), 'figures.csv')).toEqual({ ok: true, text: 'a,b\n1,2' })
    expect(await fileText(new Uint8Array([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00]), 'wide.txt')).toEqual({ ok: true, text: 'hi' })
  })

  it("reads a Word document's paragraphs", async () => {
    const docx = zip({
      '[Content_Types].xml': '<Types/>',
      'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Lease &amp; terms</w:t></w:r></w:p><w:p><w:r><w:t>Rent</w:t><w:tab/><w:t>R10</w:t></w:r></w:p></w:body></w:document>',
    })
    expect(await fileText(docx, 'Lease.docx')).toEqual({ ok: true, text: 'Lease & terms\nRent\tR10' })
  })

  it("reads a workbook's sheets, shared and inline strings and numbers", async () => {
    const xlsx = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Budget" r:id="rId1"/><sheet name="Notes" r:id="rId2"/></sheets></workbook>',
      'xl/sharedStrings.xml': '<sst><si><t>Item</t></si><si><r><t>Co</t></r><r><t>st</t></r></si></sst>',
      'xl/worksheets/sheet1.xml': '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Paper</t></is></c><c r="B2"><v>12.5</v></c></row></sheetData>',
      'xl/worksheets/sheet2.xml': '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>None</t></is></c></row></sheetData>',
    }, true)
    expect(await fileText(xlsx, 'Budget.xlsx')).toEqual({ ok: true, text: '# Budget\nItem\tCost\nPaper\t12.5\n\n# Notes\nNone' })
  })

  it("reads a presentation's slides in their order", async () => {
    const slide = (words: string) => `<p:sld><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:sld>`
    const pptx = zip({ 'ppt/slides/slide10.xml': slide('Ten'), 'ppt/slides/slide2.xml': slide('Two'), 'ppt/slides/slide1.xml': slide('One') })
    const read = await fileText(pptx, 'Deck.pptx')
    expect(read).toMatchObject({ ok: true })
    expect(read.ok && read.text).toBe('# Slide 1\nOne\n\n# Slide 2\nTwo\n\n# Slide 3\nTen')
  })

  it('reads an OpenDocument text', async () => {
    const odt = zip({ 'content.xml': '<office:text><text:h>Title</text:h><text:p>Body <text:span>here</text:span></text:p></office:text>' })
    expect(await fileText(odt, 'Note.odt')).toEqual({ ok: true, text: 'Title\nBody here' })
  })

  it('says when a file is not one it reads, or is broken', async () => {
    expect(await fileText(text('x'), 'photo.png')).toEqual({ ok: false, error: "A .png file can't be read as text here." })
    expect(await fileText(text('not a zip'), 'Broken.docx')).toEqual({ ok: false, error: 'This file could not be read.' })
    expect(await fileText(zip({ 'other.xml': '<x/>' }), 'Empty.docx')).toEqual({ ok: false, error: 'This file could not be read.' })
  })
})

describe('emailText', () => {
  it('gives the headers and the plain text body of a multipart message', () => {
    const raw = [
      'From: Ann <ann@example.com>',
      'To: Bob <bob@example.com>',
      'Subject: The lease',
      'Content-Type: multipart/alternative; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Caf=C3=A9 at ten, =',
      'please.',
      '--b1',
      'Content-Type: text/html',
      '',
      '<p>Ignored</p>',
      '--b1--',
    ].join('\r\n')
    expect(emailText(raw)).toBe('From: Ann <ann@example.com>\nTo: Bob <bob@example.com>\nSubject: The lease\n\nCafé at ten, please.')
  })

  it('falls back to the HTML without its tags, and reads base64', () => {
    const html = Buffer.from('<p>Hello <b>there</b></p><script>x()</script>').toString('base64')
    const raw = `Subject: Hi\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: base64\r\n\r\n${html}`
    expect(emailText(raw)).toBe('Subject: Hi\n\nHello there')
  })
})

describe('draw.io', () => {
  const model = '<mxGraphModel><root><mxCell id="0" value="Start &amp; end"/></root></mxGraphModel>'

  it('unpacks a diagram draw.io saved packed, leaving a plain one as it is', async () => {
    const packed = deflateRawSync(Buffer.from(encodeURIComponent(model))).toString('base64')
    const file = `<mxfile><diagram id="a" name="Page-1">${packed}</diagram><diagram id="b" name="Page-2">${model}</diagram></mxfile>`
    const read = await fileText(new TextEncoder().encode(file), 'flow.drawio')
    expect(read).toEqual({ ok: true, text: `<mxfile><diagram id="a" name="Page-1">${model}</diagram><diagram id="b" name="Page-2">${model}</diagram></mxfile>` })
  })

  it('keeps a diagram that will not unpack as it was', async () => {
    const file = '<mxfile><diagram id="a">not packed at all</diagram></mxfile>'
    expect(await fileText(new TextEncoder().encode(file), 'x.drawio')).toEqual({ ok: true, text: file })
  })
})

describe('a crafted file', () => {
  it('unpacks no more than MAX_UNPACKED in all, however many parts it has', async () => {
    // Each slide is a few KB packed and 6 MB of words unpacked; together far more than one read may unpack.
    const slide = `<p:sld><a:p><a:r><a:t>${'word '.repeat(1_200_000)}</a:t></a:r></a:p></p:sld>`
    const parts: Record<string, string> = {}
    for (let i = 1; i <= 8; i++) parts[`ppt/slides/slide${i}.xml`] = slide
    const read = await fileText(zip(parts), 'Deck.pptx')
    expect(read.ok).toBe(true)
    if (!read.ok) return
    // The last piece unpacked may run a little over.
    expect(read.text.length).toBeLessThanOrEqual(MAX_UNPACKED + 64 * 1024)
    expect(read.text).toContain('# Slide 2')
    expect(read.text).not.toContain('# Slide 8')
  })

  it('refuses a spreadsheet whose one long shared string is named in many cells', async () => {
    // 15 MB of one letter packs to a few KB; 30 cells naming it would make 450 MB of text.
    const cells = '<c t="s"><v>0</v></c>'.repeat(30)
    const xlsx = zip({
      'xl/sharedStrings.xml': `<sst><si><t>${'a'.repeat(15 * 1024 * 1024)}</t></si></sst>`,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`,
    })
    expect(xlsx.length).toBeLessThan(100_000)
    expect(await fileText(xlsx, 'Budget.xlsx')).toEqual({ ok: false, error: expect.stringMatching(/more text than can be read here/) })
  }, 30_000)

  it('takes no time over openers that never close', async () => {
    const started = Date.now()
    const n = 200_000
    const sheet = `<sheetData><row r="1"><c><v>1</v></c></row>${'<row><c t="s"><v>'.repeat(n)}</sheetData>`
    const xlsx = zip({ 'xl/workbook.xml': `<workbook>${'<sheet '.repeat(n)}</workbook>`, 'xl/sharedStrings.xml': '<si><t>a'.repeat(n), 'xl/worksheets/sheet1.xml': sheet })
    expect(await fileText(xlsx, 'Book.xlsx')).toEqual({ ok: true, text: '# Sheet 1\n1' })
    const docx = zip({ 'word/document.xml': `<w:p>${'<w:t '.repeat(n)}${' \t'.repeat(n)}x</w:p>` })
    expect((await fileText(docx, 'Doc.docx')).ok).toBe(true)
    const drawio = `<mxfile><diagram>a</diagram>${'<diagram>'.repeat(n)}</mxfile>`
    expect((await fileText(text(drawio), 'x.drawio')).ok).toBe(true)
    expect(emailText(`Content-Type: text/html\r\n\r\n<p>Hi</p>${'<script>'.repeat(n)}`)).toBe('Hi')
    expect(Date.now() - started).toBeLessThan(5_000)
  })
})

describe('upTo', () => {
  it('keeps the text up to the last closer, or nothing', () => {
    expect(upTo('<a>1</a><a>2', '</a>')).toBe('<a>1</a>')
    expect(upTo('<a>1', '</a>')).toBe('')
  })
})

describe('pdfRefusal', () => {
  /** A PDF-shaped file of the objects given, each a dictionary and, when given, a stream's bytes. */
  function pdf(objects: { dict: string; stream?: Uint8Array }[]): Uint8Array {
    const parts: Buffer[] = [Buffer.from('%PDF-1.7\n', 'latin1')]
    objects.forEach((o, i) => {
      parts.push(Buffer.from(`${i + 1} 0 obj\n${o.dict}\n`, 'latin1'))
      if (o.stream) parts.push(Buffer.from('stream\r\n', 'latin1'), Buffer.from(o.stream), Buffer.from('\r\nendstream\n', 'latin1'))
      parts.push(Buffer.from('endobj\n', 'latin1'))
    })
    parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'))
    return new Uint8Array(Buffer.concat(parts))
  }
  const packed = (value: string | Buffer) => new Uint8Array(deflateSync(typeof value === 'string' ? Buffer.from(value, 'latin1') : value))
  // Made once: a little over what one stream may unpack to, and slow to make.
  const tooMuch = Buffer.alloc(MAX_PDF_STREAM + 1024, 0x20)
  const bomb = packed(tooMuch)
  const slow = 30_000

  it('takes an ordinary PDF', async () => {
    const page = packed('BT /F1 12 Tf 72 712 Td (Hello) Tj ET')
    expect(await pdfRefusal(pdf([{ dict: '<< /Type /Catalog >>' }, { dict: `<< /Length ${page.length} /Filter /FlateDecode >>`, stream: page }]))).toBeNull()
  })

  it('refuses a stream that unpacks to more than one may', async () => {
    expect(bomb.length).toBeLessThan(100_000)
    expect(await pdfRefusal(pdf([{ dict: `<< /Length ${bomb.length} /Filter /FlateDecode >>`, stream: bomb }]))).toBe(PDF_TOO_BIG)
  }, slow)

  it('counts a stream packed twice as pdf.js unpacks it', async () => {
    const twice = packed(Buffer.from(bomb))
    expect(await pdfRefusal(pdf([{ dict: `<< /Length ${twice.length} /Filter [/FlateDecode /FlateDecode] >>`, stream: twice }]))).toBe(PDF_TOO_BIG)
  }, slow)

  it('is not fooled by an "endstream" put inside the packed bytes', async () => {
    // Valid deflate whose first block is stored, holding "endstream" as it is, then the bomb.
    const word = Buffer.from(' endstream ', 'latin1')
    const stored = Buffer.alloc(5)
    stored.writeUInt8(0, 0)
    stored.writeUInt16LE(word.length, 1)
    stored.writeUInt16LE(~word.length & 0xffff, 3)
    const rest = deflateRawSync(tooMuch)
    const fooled = new Uint8Array(Buffer.concat([Buffer.from([0x78, 0x9c]), stored, word, rest]))
    expect(await pdfRefusal(pdf([{ dict: `<< /Length ${fooled.length} /Filter /FlateDecode >>`, stream: fooled }]))).toBe(PDF_TOO_BIG)
  }, slow)

  it("refuses packings it can't count, however their names are written", async () => {
    for (const filter of ['/LZWDecode', '/RunLengthDecode', '/RL', '[/FlateDecode/AHx]', '/A#38#35', '/ASCII85Decode']) {
      expect(await pdfRefusal(pdf([{ dict: `<< /Length 3 /Filter ${filter} >>`, stream: new Uint8Array([1, 2, 3]) }]))).toBe(PDF_PACKED)
    }
  })

  it('looks for those names in object streams too', async () => {
    const objects = packed('5 0 /RunLengthDecode')
    expect(await pdfRefusal(pdf([{ dict: `<< /Type /ObjStm /N 1 /First 4 /Length ${objects.length} /Filter /FlateDecode >>`, stream: objects }]))).toBe(PDF_PACKED)
  })

  it('refuses Brotli, which pdf.js unpacks and this does not count', async () => {
    expect(await pdfRefusal(pdf([{ dict: '<< /Length 3 /Filter /BrotliDecode >>', stream: new Uint8Array([1, 2, 3]) }]))).toBe(PDF_PACKED)
  })

  it('refuses a picture packing named in packed objects, where it can only be a filter given by reference', async () => {
    const objects = packed('12 0 /DCTDecode')
    const file = pdf([
      { dict: `<< /Length 3 /Filter 12 0 R >>`, stream: new Uint8Array([0xff, 0xd8, 0xff]) },
      { dict: `<< /Type /ObjStm /N 1 /First 5 /Length ${objects.length} /Filter /FlateDecode >>`, stream: objects },
    ])
    expect(await pdfRefusal(file)).toBe(PDF_PACKED)
    // Behind a long comment too, which pdf.js skips.
    const hidden = packed(`%${'x'.repeat(10_000)}\n12 0 [/Fl#61teDecode /JPX]`)
    expect(await pdfRefusal(pdf([{ dict: `<< /Type /ObjStm /Length ${hidden.length} /Filter /FlateDecode >>`, stream: hidden }]))).toBe(PDF_PACKED)
  })

  it('takes a page holding a JPEG picture inline', async () => {
    const page = packed('q BI /W 1 /H 1 /CS /G /BPC 8 /F /DCT ID \xff\xd8\xff\xd9 EI Q BT (Hello) Tj ET')
    expect(await pdfRefusal(pdf([{ dict: `<< /Length ${page.length} /Filter /FlateDecode >>`, stream: page }]))).toBeNull()
  })

  it('refuses an encrypted PDF', async () => {
    const file = Buffer.concat([Buffer.from(pdf([{ dict: '<< /Type /Catalog >>' }])), Buffer.from('trailer << /Encrypt 9 0 R >>', 'latin1')])
    expect(await pdfRefusal(new Uint8Array(file))).toBe(PDF_LOCKED)
  })

  it('takes no time over many streams with no end', async () => {
    const started = Date.now()
    const many = Buffer.from('stream\n\x78\x9c'.repeat(200_000), 'latin1')
    expect(await pdfRefusal(new Uint8Array(many))).not.toBe(PDF_TOO_BIG)
    expect(Date.now() - started).toBeLessThan(10_000)
  }, slow)

  it('takes no time over a last line of "stream" with no line break after it', async () => {
    const started = Date.now()
    const line = Buffer.from('%PDF-1.4\n' + ' stream'.repeat(150_000), 'latin1')
    expect(await pdfRefusal(new Uint8Array(line))).toBeNull()
    expect(Date.now() - started).toBeLessThan(2_000)
  }, slow)

  it('finds a stream after a line ended by \\r alone, in a file with no \\n', async () => {
    const file = Buffer.concat([Buffer.from('1 0 obj << /Filter /FlateDecode >> stream\r', 'latin1'), bomb, Buffer.from('\rendstream', 'latin1')])
    expect(await pdfRefusal(new Uint8Array(file))).toBe(PDF_TOO_BIG)
  }, slow)
})

describe('withoutPictureFilters', () => {
  const bytes = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'))
  const read = (b: Uint8Array) => Buffer.from(b).toString('latin1')

  it('writes over every picture packing\'s name, however it is written, and moves nothing', () => {
    const file = '<< /Filter /DCTDecode >> << /Filter [/FlateDecode /JPX] >> << /F /CCITTFax#44ecode >> 12 0 obj /JBIG2Decode endobj << /F/CCF>>'
    const out = read(withoutPictureFilters(bytes(file)))
    expect(out).toBe('<< /Filter /XXXXXXXXX >> << /Filter [/FlateDecode /XXX] >> << /F /XXXXXXXXXXXXXXXX >> 12 0 obj /XXXXXXXXXXX endobj << /F/XXX>>')
    expect(out.length).toBe(file.length)
  })

  it('leaves other names, and a file with none, as they are', () => {
    const file = bytes('<< /Filter /FlateDecode /Name /DCTDecodeX /Subtype /Image /DCT#4 >>')
    expect(withoutPictureFilters(file)).toBe(file)
  })
})
