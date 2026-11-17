import { describe, expect, it } from 'vitest'
import { BUILTIN_PLACEHOLDERS, extractPlaceholders, keyFromLabel, labelFromKey, orderFieldKeys, previewFields } from '../../src/lib/template-fields'
import {
  BUILTIN_PLACEHOLDERS as SERVER_BUILTINS,
  extractPlaceholders as serverExtract,
  labelFromKey as serverLabel,
  orderFieldKeys as serverOrder,
} from '../../supabase/functions/_shared/template-rules.ts'
import type { TemplateField, TemplateSection } from '../../src/lib/api/templates'

const section = (body: string): TemplateSection => ({
  key: 's',
  title: 'S',
  body,
  edit_mode: 'open',
  default_included: true,
  include_if: null,
})

const field = (key: string, over: Partial<TemplateField> = {}): TemplateField => ({
  key,
  label: labelFromKey(key),
  type: 'text',
  required: false,
  default_value: '',
  help_text: '',
  options: [],
  config: {},
  sort_order: 0,
  is_orphaned: false,
  ...over,
})

describe('the editor agrees with the server', () => {
  it('knows the same built-in placeholders', () => {
    expect([...BUILTIN_PLACEHOLDERS]).toEqual([...SERVER_BUILTINS])
  })

  it.each([
    'Dear {client_name}, from {start_date} to {end_date}.',
    '{a}{b}{a} {Not_This} {1x} {ok_2} {}',
    'Nothing here',
  ])('extracts the same placeholders from %s', (body) => {
    expect(extractPlaceholders([section(body)])).toEqual(serverExtract([section(body)]))
  })

  it.each([
    [['a', 'new', 'b'], [['b', 0], ['a', 1]], []],
    [['a', 'b', 'c'], [], ['c', 'a']],
    [['x', 'y'], [['y', 0]], ['x']],
  ] as [string[], [string, number][], string[]][])('orders %j the same way', (keys, saved, order) => {
    expect(orderFieldKeys(keys, new Map(saved), order)).toEqual(serverOrder(keys, new Map(saved), order))
  })

  it('labels keys the same way', () => {
    expect(labelFromKey('rate_table_2')).toBe(serverLabel('rate_table_2'))
  })
})

describe('keyFromLabel', () => {
  it('turns a typed name into a placeholder key', () => {
    expect(keyFromLabel('Contract Type')).toBe('contract_type')
    expect(keyFromLabel('  Start date (UTC) ')).toBe('start_date_utc')
  })

  it('refuses a name that does not start with a letter', () => {
    expect(keyFromLabel('2nd party')).toBe('')
  })
})

describe('previewFields', () => {
  it('marks new placeholders, keeps saved ones and orphans the vanished', () => {
    const view = previewFields([field('contact_name', { label: 'Client' }), field('old')], [section('{contact_name} {fresh}')], {}, [])
    expect(view.map((f) => [f.key, f.isNew, f.is_orphaned])).toEqual([
      ['contact_name', false, false],
      ['fresh', true, false],
      ['old', false, true],
    ])
    expect(view[0].label).toBe('Client')
  })

  it('applies edits and drops fields marked for deletion', () => {
    const view = previewFields([field('old')], [section('{a}')], { a: { label: 'Alpha' } }, ['old'])
    expect(view.map((f) => f.label)).toEqual(['Alpha'])
  })
})
