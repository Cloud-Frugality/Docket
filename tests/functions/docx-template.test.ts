import { describe, expect, it } from 'vitest'
import {
  parsePlaceholder,
  readDocxFile,
  readDocxTemplate,
} from '../../supabase/functions/_shared/docx-template.ts'
import { BUILTIN_PLACEHOLDERS } from '../../supabase/functions/_shared/template-rules.ts'

const BUILTINS = [...BUILTIN_PLACEHOLDERS]

// A paragraph, optionally styled; text split across runs the way Word does.
const p = (text: string | string[], style = '') =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${(Array.isArray(text) ? text : [text])
    .map((t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`)
    .join('')}</w:p>`
const doc = (...paras: string[]) => `<w:document><w:body>${paras.join('')}<w:sectPr/></w:body></w:document>`

describe('parsePlaceholder', () => {
  it('reads the name, type, options and whether it is required', () => {
    expect(parsePlaceholder('{Client_Contact}', BUILTINS)).toEqual({
      ok: true, key: 'client_contact', label: 'Client Contact', type: 'text', required: true, options: [], builtin: false,
    })
    expect(parsePlaceholder('{Start_Date-DateControl}', BUILTINS)).toMatchObject({ key: 'start_date', type: 'date' })
    expect(parsePlaceholder('{Document_Type-Selection:Statement_of_Work:Managed_Services}', BUILTINS)).toMatchObject({
      type: 'select',
      options: ['Statement of Work', 'Managed Services'],
    })
    expect(parsePlaceholder('{PO_Number?}', BUILTINS)).toMatchObject({ required: false, type: 'text' })
    expect(parsePlaceholder('{PO_Number-Number?}', BUILTINS)).toMatchObject({ required: false, type: 'number' })
    expect(parsePlaceholder('{Client_Name}', BUILTINS)).toMatchObject({ builtin: true, key: 'client_name' })
    expect(parsePlaceholder('{Our_Company_Name}', BUILTINS)).toMatchObject({ builtin: true, key: 'our_registered_name' })
  })

  it('names what is wrong', () => {
    expect(parsePlaceholder('{Start-Dat}', BUILTINS)).toMatchObject({ ok: false })
    expect(parsePlaceholder('{Kind-Selection}', BUILTINS)).toMatchObject({ ok: false })
    expect(parsePlaceholder('{Count-Number:One}', BUILTINS)).toMatchObject({ ok: false })
  })
})

describe('readDocxTemplate', () => {
  it('splits at Heading 1, joins split runs and keeps field order', () => {
    const t = readDocxTemplate(
      doc(
        p('Statement of Work', 'Title'),
        p(['Prepared for {Client', '_Name} on {Start_Date-DateControl}.']),
        p('Scope', 'Heading1'),
        p('Detail', 'Heading2'),
        p('We deliver {Services-MultiSelection:Cloud:Security}.'),
        p('Fees', 'Heading1'),
        p('{Fees-Table}'),
        p('Starting {Start_Date}, optional PO {PO_Number?}.'),
      ),
      [`<w:hdr>${p('Ref {Reference_Number}')}</w:hdr>`],
      BUILTINS,
    )
    expect(t.problems).toEqual([])
    expect(t.sections.map((s) => [s.key, s.title])).toEqual([
      ['statement_of_work', 'Statement of Work'],
      ['scope', 'Scope'],
      ['fees', 'Fees'],
    ])
    expect(t.sections[0].body).toBe('Prepared for {client_name} on {start_date}.')
    expect(t.sections[1].body).toBe('## Detail\n\nWe deliver {services}.')
    expect(t.fields.map((f) => [f.key, f.type, f.required])).toEqual([
      ['start_date', 'date', true],
      ['services', 'multi_select', true],
      ['fees', 'table', true],
      ['po_number', 'text', false],
    ])
    expect(t.builtins).toEqual(['client_name', 'reference_number'])
  })

  it('reports clashing definitions and bad placeholders', () => {
    const t = readDocxTemplate(doc(p('Intro', 'Heading1'), p('{Kind-Selection:A:B} then {Kind-Number} and {Bad-Nope}')), [], BUILTINS)
    expect(t.problems).toHaveLength(2)
  })
})

// A zip of the given files; stored or deflated.
async function zip(files: Record<string, string>, deflate: boolean): Promise<Uint8Array> {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text)
    const data = deflate
      ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
      : raw
    const n = enc.encode(name)
    const local = new Uint8Array(30 + n.length + data.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(8, deflate ? 8 : 0, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, raw.length, true)
    lv.setUint16(26, n.length, true)
    local.set(n, 30)
    local.set(data, 30 + n.length)
    const central = new Uint8Array(46 + n.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(10, deflate ? 8 : 0, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, raw.length, true)
    cv.setUint16(28, n.length, true)
    cv.setUint32(42, offset, true)
    central.set(n, 46)
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const dirSize = centrals.reduce((s, c) => s + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, centrals.length, true)
  ev.setUint16(10, centrals.length, true)
  ev.setUint32(12, dirSize, true)
  ev.setUint32(16, offset, true)
  const out = new Uint8Array(offset + dirSize + 22)
  let at = 0
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}

describe('readDocxFile', () => {
  it('reads a stored or deflated .docx with its footer', async () => {
    for (const deflate of [false, true]) {
      const bytes = await zip(
        {
          'word/document.xml': doc(p('Intro', 'Heading1'), p('Hello {Contact_Person}')),
          'word/footer1.xml': `<w:ftr>${p('{Region-Selection:North:South}')}</w:ftr>`,
        },
        deflate,
      )
      const t = await readDocxFile(bytes, BUILTINS)
      expect(t.problems).toEqual([])
      expect(t.fields.map((f) => f.key)).toEqual(['contact_person', 'region'])
    }
  })

  it('refuses a file that is not a .docx', async () => {
    const t = await readDocxFile(new TextEncoder().encode('not a zip at all, just text'), BUILTINS)
    expect(t.problems).toEqual(['That file is not a Word document (.docx).'])
  })
})

describe('templateFromDocx', () => {
  it('takes text and fields from the file, and app-only settings from before', async () => {
    const { templateFromDocx } = await import('../../supabase/functions/_shared/docx-template.ts')
    const read = readDocxTemplate(doc(p('Fees', 'Heading1'), p('{Fees-Table} {Kind-Selection:A:B}')), [], BUILTINS)
    const next = templateFromDocx(
      read,
      [{ key: 'fees', edit_mode: 'locked', default_included: false, include_if: null }],
      [
        { key: 'fees', type: 'table', default_value: '', help_text: 'Rates', config: { columns: [{ key: 'role' }] } },
        { key: 'kind', type: 'text', default_value: 'A', help_text: '', config: { stale: true } },
      ],
    )
    expect(next.sections[0]).toMatchObject({ key: 'fees', edit_mode: 'locked', default_included: false })
    expect(next.fields[0]).toMatchObject({ key: 'fees', type: 'table', help_text: 'Rates', config: { columns: [{ key: 'role' }] } })
    expect(next.fields[1]).toMatchObject({ key: 'kind', type: 'select', options: ['A', 'B'], default_value: 'A', config: {} })
  })
})
