import { describe, expect, it } from 'vitest'
import {
  canSeeDocument,
  draftDeleteError,
  drawTables,
  fillPlaceholders,
  formatDay,
  formatReference,
  GENERATED_DOCUMENT_STATUSES as SERVER_STATUSES,
  formFields,
  materialiseSections,
  normalizeFieldValues,
  referencePatternError,
  sectionIncluded,
  sequenceScope,
} from '../../supabase/functions/_shared/document-generation.ts'
import { GENERATED_DOCUMENT_STATUSES } from '../../src/lib/constants'
import { fieldPlaceholders, type FieldDef, type Section } from '../../supabase/functions/_shared/template-rules.ts'

const field = (key: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label: key,
  type,
  required: false,
  default_value: '',
  help_text: '',
  options: [],
  config: {},
  sort_order: 0,
  is_orphaned: false,
  ...extra,
})

const section = (key: string, body: string, extra: Partial<Section> = {}): Section => ({
  key,
  title: key,
  body,
  edit_mode: 'open',
  default_included: true,
  include_if: null,
  ...extra,
})

const settings = { dateFormat: 'dd MMM yyyy', currencySymbol: 'R' }

describe('built-in placeholders', () => {
  it('never become form fields', () => {
    expect(fieldPlaceholders([section('a', '{client_name} agrees to {scope_summary} on {document_date}')])).toEqual(['scope_summary'])
    expect(formFields([field('client_name', 'text'), field('fee', 'currency')]).map((f) => f.key)).toEqual(['fee'])
  })
})

describe('normalizeFieldValues', () => {
  it('checks each value against its type', () => {
    const fields = [field('fee', 'currency'), field('start', 'date'), field('kind', 'select', { options: ['A', 'B'] })]
    expect(normalizeFieldValues(fields, { fee: '1500.5', start: '2026-11-01', kind: 'A' })).toEqual({
      ok: true,
      value: { fee: 1500.5, start: '2026-11-01', kind: 'A' },
    })
    expect(normalizeFieldValues(fields, { start: '2026-02-30' }).ok).toBe(false)
    expect(normalizeFieldValues(fields, { kind: 'C' }).ok).toBe(false)
  })

  it('refuses a missing required value, but a required yes/no can be no', () => {
    expect(normalizeFieldValues([field('scope', 'text', { required: true })], { scope: '  ' })).toEqual({ ok: false, error: 'scope is required.' })
    expect(normalizeFieldValues([field('agreed', 'boolean', { required: true })], { agreed: false }).ok).toBe(true)
  })

  it('checks table cells by column and the minimum row count', () => {
    const table = field('rates', 'table', {
      config: { columns: [{ key: 'role', label: 'Role', type: 'text' }, { key: 'rate', label: 'Rate', type: 'currency' }], min_rows: 1 },
    })
    expect(normalizeFieldValues([table], { rates: [{ role: 'Analyst', rate: '950' }] })).toEqual({
      ok: true,
      value: { rates: [{ role: 'Analyst', rate: 950 }] },
    })
    expect(normalizeFieldValues([table], { rates: [] }).ok).toBe(false)
    expect(normalizeFieldValues([table], { rates: [{ rate: 'lots' }] }).ok).toBe(false)
  })
})

describe('sectionIncluded', () => {
  it('follows the condition, then the toggle for a removable section', () => {
    const conditional = section('ms', '', { include_if: { field: 'type', equals: 'managed' } })
    expect(sectionIncluded(conditional, { type: 'managed' }, {})).toBe(true)
    expect(sectionIncluded(conditional, { type: 'project' }, {})).toBe(false)
    const removable = section('extra', '', { edit_mode: 'removable', default_included: false })
    expect(sectionIncluded(removable, {}, {})).toBe(false)
    expect(sectionIncluded(removable, {}, { extra: true })).toBe(true)
    expect(sectionIncluded(section('plain', ''), {}, { plain: false })).toBe(true)
  })
})

describe('fillPlaceholders', () => {
  it('fills built-ins and formatted values, and leaves tables for rendering', () => {
    const fields = [field('fee', 'currency'), field('start', 'date'), field('rates', 'table'), field('agreed', 'boolean')]
    const text = '{client_name}: {fee} from {start}. {rates} Agreed: {agreed}. {unknown}'
    expect(fillPlaceholders(text, fields, { fee: 125000, start: '2026-11-01', agreed: true }, { client_name: 'Meridian' }, settings)).toBe(
      'Meridian: R 125 000.00 from 01 Nov 2026. {rates} Agreed: Yes. {unknown}',
    )
  })

  it('prints dates in the organisation format', () => {
    expect(formatDay('2026-10-31', 'MM/dd/yyyy')).toBe('10/31/2026')
    expect(formatDay('2026-10-31', 'dd/MM/yyyy')).toBe('31/10/2026')
  })

  it('keeps left-out sections, switched off', () => {
    const out = materialiseSections([section('a', 'Hi {client_name}'), section('b', 'x', { edit_mode: 'removable', default_included: false })], [], {}, {}, { client_name: 'M' }, settings)
    expect(out.map((s) => [s.current_text, s.is_included])).toEqual([['Hi M', true], ['x', false]])
  })
})

describe('reference numbers', () => {
  it('fills the pattern and drops empty parts cleanly', () => {
    const parts = { prefix: 'CXD', client: 'Meridian Bank', category: 'SOW', year: 2026, seq: 42 }
    expect(formatReference('{prefix}-{category}-{year}-{seq}', parts)).toBe('CXD-SOW-2026-0042')
    expect(formatReference('{prefix}-{client}-{category}-{year}-{seq}', parts)).toBe('CXD-MERIDIANBANK-SOW-2026-0042')
    expect(formatReference('{prefix}-{client}-{category}-{seq}', { ...parts, client: '', category: '' })).toBe('CXD-0042')
  })

  it('restarts the count only for the parts the pattern shows', () => {
    expect(sequenceScope('{prefix}-{category}-{year}-{seq}', { category: 'SOW', year: 2026 })).toEqual({ category: 'SOW', year: 2026 })
    expect(sequenceScope('{prefix}-{seq}', { category: 'SOW', year: 2026 })).toEqual({ category: '', year: 0 })
  })

  it('refuses patterns without a running number or with unknown tokens', () => {
    expect(referencePatternError('{prefix}-{seq}')).toBeNull()
    expect(referencePatternError('{prefix}-{year}')).toMatch(/needs \{seq\}/)
    expect(referencePatternError('{prefix}-{month}-{seq}')).toMatch(/isn't a reference token/)
    expect(referencePatternError('{prefix} {seq}')).toMatch(/can only add/)
  })
})

describe('who sees and deletes a document', () => {
  const member = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] as string[] }
  const doc = { team_id: 't1', created_by: 'someone', status: 'draft' }

  it("All sees the team's documents, Own only your own", () => {
    expect(canSeeDocument(member, 2, 'me', doc)).toBe(true)
    expect(canSeeDocument(member, 1, 'me', doc)).toBe(false)
    expect(canSeeDocument(member, 1, 'someone', doc)).toBe(true)
    expect(canSeeDocument(member, 2, 'me', { ...doc, team_id: 't2' })).toBe(false)
  })

  it('a draft goes only by its author or a team admin, and only while a draft', () => {
    expect(draftDeleteError(member, 'someone', doc)).toBeNull()
    expect(draftDeleteError(member, 'me', doc)).toMatch(/author or a team admin/)
    expect(draftDeleteError({ ...member, adminTeamIds: ['t1'] }, 'me', doc)).toBeNull()
    expect(draftDeleteError(member, 'someone', { ...doc, status: 'in_review' })).toMatch(/Only a draft/)
  })
})

describe('drawTables', () => {
  it('draws a table field as Markdown with its totals, and leaves other text alone', () => {
    const rates = field('rates', 'table', {
      config: { columns: [{ key: 'role', label: 'Role', type: 'text' }, { key: 'rate', label: 'Rate', type: 'currency' }], show_totals: ['rate'] },
    })
    const text = drawTables('Rates:{rates}Done {other}', [rates], { rates: [{ role: 'Analyst', rate: 1000 }, { role: 'Lead', rate: 1500 }] }, settings)
    expect(text).toContain('| Role | Rate |')
    expect(text).toContain('| Analyst | R 1 000.00 |')
    expect(text).toContain('| **Total** | **R 2 500.00** |')
    expect(text).toContain('Done {other}')
    expect(drawTables('{rates}', [rates], { rates: [{ role: 'A|B' }] }, settings)).toContain('| A\\|B |')
  })
})

describe('the app agrees with the server', () => {
  it('on the document statuses', () => {
    expect([...GENERATED_DOCUMENT_STATUSES]).toEqual([...SERVER_STATUSES])
  })
})
