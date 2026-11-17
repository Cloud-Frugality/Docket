import { describe, expect, it } from 'vitest'
import { columnTotal, conditionHolds, initialValues, isMissing, toPayloadValues } from '../../src/lib/document-form'
import type { TemplateField } from '../../src/lib/api/templates'

const field = (key: string, type: TemplateField['type'], over: Partial<TemplateField> = {}): TemplateField => ({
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
  ...over,
})

describe('initialValues', () => {
  it('starts each field on its default, and a table on its minimum rows', () => {
    const values = initialValues([
      field('a', 'text', { default_value: 'Acme' }),
      field('b', 'boolean', { default_value: 'Yes' }),
      field('c', 'multi_select', { options: ['X', 'Y'], default_value: 'Y, Z' }),
      field('d', 'select', { options: ['X'], default_value: 'Nope' }),
      field('t', 'table', { config: { min_rows: 2 } }),
    ])
    expect(values).toEqual({ a: 'Acme', b: true, c: ['Y'], d: '', t: [{}, {}] })
  })
})

describe('isMissing', () => {
  it('only counts required fields, and never a yes/no', () => {
    expect(isMissing(field('a', 'text', { required: true }), '  ')).toBe(true)
    expect(isMissing(field('a', 'text'), '')).toBe(false)
    expect(isMissing(field('a', 'boolean', { required: true }), false)).toBe(false)
    expect(isMissing(field('a', 'multi_select', { required: true }), [])).toBe(true)
  })
})

describe('toPayloadValues', () => {
  it('turns typed numbers and money into numbers, blanks into null', () => {
    const fields = [
      field('fee', 'currency'),
      field('days', 'number'),
      field('note', 'text'),
      field('rates', 'table', { config: { columns: [{ key: 'role', label: 'Role', type: 'text' }, { key: 'rate', label: 'Rate', type: 'currency' }] } }),
    ]
    expect(toPayloadValues(fields, { fee: '125 000.50', days: '', note: ' ', rates: [{ role: 'Analyst', rate: '1 250' }, { role: '' }] })).toEqual({
      fee: 125000.5,
      days: null,
      note: null,
      rates: [{ role: 'Analyst', rate: 1250 }, {}],
    })
  })
})

describe('conditionHolds and columnTotal', () => {
  it('reads a section condition and totals a money column', () => {
    const section = { key: 's', title: 'S', editMode: 'removable' as const, defaultIncluded: true, includeIf: { field: 'kind', equals: 'managed' } }
    expect(conditionHolds(section, { kind: 'managed' })).toBe(true)
    expect(conditionHolds(section, { kind: 'project' })).toBe(false)
    expect(columnTotal([{ rate: '1 000' }, { rate: '250.5' }, {}], 'rate', true)).toBe(1250.5)
  })
})
