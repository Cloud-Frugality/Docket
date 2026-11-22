import { describe, expect, it } from 'vitest'
import { MAX_CATEGORY_FIELDS, parseCategoryFields, parseCustomValues, storedFields, type CategoryField } from '../../supabase/functions/_shared/document-fields.ts'
import { parseDocumentMetadata } from '../../supabase/functions/_shared/document-rules.ts'

const FIELDS: CategoryField[] = [
  { key: 'counterparty', label: 'Counterparty', type: 'text', options: [], required: true },
  { key: 'value', label: 'Contract Value', type: 'number', options: [], required: false },
  { key: 'renewal', label: 'Renewal Date', type: 'date', options: [], required: false },
  { key: 'risk', label: 'Risk', type: 'choice', options: ['Low', 'High'], required: false },
]

describe('parseCategoryFields', () => {
  it('keeps well-formed fields, trimming names and dropping repeated choices', () => {
    const parsed = parseCategoryFields([
      { key: 'risk', label: '  Risk  ', type: 'choice', options: ['Low', ' Low ', 'High', ''], required: true },
      { key: 'note', label: 'Note', type: 'text', options: ['ignored'] },
    ])
    expect(parsed).toEqual({
      ok: true,
      fields: [
        { key: 'risk', label: 'Risk', type: 'choice', options: ['Low', 'High'], required: true },
        { key: 'note', label: 'Note', type: 'text', options: [], required: false },
      ],
    })
  })

  it('refuses a missing name or type, a repeated key or name, and a choice with nothing to choose', () => {
    expect(parseCategoryFields('nope').ok).toBe(false)
    expect(parseCategoryFields([{ key: 'a', label: '', type: 'text' }]).ok).toBe(false)
    expect(parseCategoryFields([{ key: 'a', label: 'A', type: 'colour' }]).ok).toBe(false)
    expect(parseCategoryFields([{ key: 'Bad Key', label: 'A', type: 'text' }]).ok).toBe(false)
    expect(parseCategoryFields([{ key: 'a', label: 'A', type: 'text' }, { key: 'a', label: 'B', type: 'text' }]).ok).toBe(false)
    expect(parseCategoryFields([{ key: 'a', label: 'Same', type: 'text' }, { key: 'b', label: 'same', type: 'text' }]).ok).toBe(false)
    expect(parseCategoryFields([{ key: 'a', label: 'A', type: 'choice', options: [] }]).ok).toBe(false)
  })

  it('caps how many fields a category has', () => {
    const many = Array.from({ length: MAX_CATEGORY_FIELDS + 1 }, (_, i) => ({ key: `f${i}`, label: `Field ${i}`, type: 'text' }))
    expect(parseCategoryFields(many).ok).toBe(false)
  })

  it('reads what is stored forgivingly', () => {
    expect(storedFields(null)).toEqual([])
    expect(storedFields(FIELDS)).toEqual(FIELDS)
  })
})

describe('parseCustomValues', () => {
  it('keeps answers to the category\'s own fields and drops anything else', () => {
    expect(parseCustomValues(FIELDS, { counterparty: ' Acme ', value: 1200, renewal: '2027-01-31', risk: 'Low', stray: 'x' })).toEqual({
      ok: true,
      values: { counterparty: 'Acme', value: '1200', renewal: '2027-01-31', risk: 'Low' },
    })
  })

  it('leaves an optional field out when it is empty', () => {
    expect(parseCustomValues(FIELDS, { counterparty: 'Acme', value: '' })).toEqual({ ok: true, values: { counterparty: 'Acme' } })
  })

  it('refuses a missing required answer, a bad number, a bad date and an unknown choice', () => {
    expect(parseCustomValues(FIELDS, {}).ok).toBe(false)
    expect(parseCustomValues(FIELDS, { counterparty: 'Acme', value: 'lots' }).ok).toBe(false)
    expect(parseCustomValues(FIELDS, { counterparty: 'Acme', renewal: '31/01/2027' }).ok).toBe(false)
    expect(parseCustomValues(FIELDS, { counterparty: 'Acme', risk: 'Medium' }).ok).toBe(false)
  })
})

describe('parseDocumentMetadata with a category\'s fields', () => {
  const allowed = { types: ['Contract', 'Other'], binding: ['Contract'], fields: { Contract: FIELDS } }

  it('checks the answers against the chosen type', () => {
    const ok = parseDocumentMetadata(allowed, { documentType: 'Contract', status: 'Draft', custom: { counterparty: 'Acme' } })
    expect(ok.ok && ok.value.custom).toEqual({ counterparty: 'Acme' })
    expect(parseDocumentMetadata(allowed, { documentType: 'Contract', status: 'Draft' }).ok).toBe(false)
  })

  it('drops answers when the type has no fields', () => {
    const other = parseDocumentMetadata(allowed, { documentType: 'Other', status: 'Draft', custom: { counterparty: 'Acme' } })
    expect(other.ok && other.value.custom).toEqual({})
  })
})
