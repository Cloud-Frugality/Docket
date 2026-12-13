import { describe, expect, it } from 'vitest'
import { builtInShows, MAX_CATEGORY_FIELDS, parseCategoryFields, parseCustomValues, shapeChange, showWhenRefusal, storedFields, type CategoryField } from '../../supabase/functions/_shared/document-fields.ts'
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

describe('a field\'s settings', () => {
  const one = (field: Record<string, unknown>) => parseCategoryFields([{ key: 'f', label: 'F', options: [], ...field }])
  const kept = (field: Record<string, unknown>) => {
    const parsed = one(field)
    if (!parsed.ok) throw new Error(parsed.error)
    return parsed.fields[0]
  }
  const answer = (field: Record<string, unknown>, value: unknown, today = '2026-12-10') => parseCustomValues([kept(field)], { f: value }, today)

  it('are left out when not set, so a plain field is the shape it always was', () => {
    expect(kept({ type: 'text', maxLength: '', format: null, help: ' ' })).toEqual({ key: 'f', label: 'F', type: 'text', options: [], required: false })
  })

  it('are kept for their own type and dropped for another', () => {
    expect(kept({ type: 'text', lines: 'multi', maxLength: 500, min: 3, help: 'Say why.' })).toMatchObject({ lines: 'multi', maxLength: 500, help: 'Say why.' })
    expect(kept({ type: 'text', min: 3 })).not.toHaveProperty('min')
    expect(kept({ type: 'number', min: 0, max: 100, decimals: 2, suffix: '%' })).toMatchObject({ min: 0, max: 100, decimals: 2, suffix: '%' })
    expect(kept({ type: 'date', mode: 'range', earliest: 'today', latest: '2030-01-01' })).toMatchObject({ mode: 'range', earliest: 'today', latest: '2030-01-01' })
    expect(kept({ type: 'choice', options: ['A', 'B'], multiple: true })).toMatchObject({ multiple: true })
  })

  it('are refused when they make no sense', () => {
    expect(one({ type: 'text', maxLength: 201 }).ok).toBe(false)
    expect(one({ type: 'text', lines: 'multi', maxLength: 2000 }).ok).toBe(true)
    expect(one({ type: 'text', lines: 'multi', format: 'email' }).ok).toBe(false)
    expect(one({ type: 'text', format: 'shouting' }).ok).toBe(false)
    expect(one({ type: 'number', min: 5, max: 1 }).ok).toBe(false)
    expect(one({ type: 'number', decimals: 7 }).ok).toBe(false)
    expect(one({ type: 'number', prefix: 'far too long a mark' }).ok).toBe(false)
    expect(one({ type: 'date', mode: 'weekly' }).ok).toBe(false)
    expect(one({ type: 'date', earliest: '2027-01-01', latest: '2026-01-01' }).ok).toBe(false)
    expect(one({ type: 'date', earliest: 'tomorrow' }).ok).toBe(false)
    expect(one({ type: 'choice', options: ['A; B', 'C'], multiple: true }).ok).toBe(false)
  })

  it('check a default as an answer', () => {
    expect(kept({ type: 'number', min: 1, default: 5 }).default).toBe('5')
    expect(one({ type: 'number', min: 1, default: 0 }).ok).toBe(false)
    expect(kept({ type: 'choice', options: ['A', 'B'], multiple: true, default: 'B; A' }).default).toBe('A; B')
  })

  it('narrow a text answer', () => {
    expect(answer({ type: 'text', maxLength: 3 }, 'abcd').ok).toBe(false)
    expect(answer({ type: 'text', format: 'alphanumeric' }, 'Unit 7 Café').ok).toBe(true)
    expect(answer({ type: 'text', format: 'alphanumeric' }, 'a_b!').ok).toBe(false)
    expect(answer({ type: 'text', format: 'digits' }, '0042').ok).toBe(true)
    expect(answer({ type: 'text', format: 'digits' }, '4.2').ok).toBe(false)
    expect(answer({ type: 'text', format: 'email' }, 'a@b.co').ok).toBe(true)
    expect(answer({ type: 'text', format: 'email' }, 'a at b').ok).toBe(false)
    expect(answer({ type: 'text', format: 'url' }, 'https://example.com/x').ok).toBe(true)
    expect(answer({ type: 'text', format: 'url' }, 'example.com').ok).toBe(false)
  })

  it('keep the line breaks of a text of several lines', () => {
    expect(answer({ type: 'text', lines: 'multi' }, ' one \r\n two ')).toEqual({ ok: true, values: { f: 'one\ntwo' } })
    expect(answer({ type: 'text' }, 'one\ntwo')).toEqual({ ok: true, values: { f: 'one two' } })
  })

  it('narrow a number', () => {
    expect(answer({ type: 'number', min: 0, max: 10 }, '10').ok).toBe(true)
    expect(answer({ type: 'number', min: 0, max: 10 }, '-1').ok).toBe(false)
    expect(answer({ type: 'number', min: 0, max: 10 }, 11).ok).toBe(false)
    expect(answer({ type: 'number', decimals: 0 }, '3.0').ok).toBe(true)
    expect(answer({ type: 'number', decimals: 0 }, '3.5').ok).toBe(false)
    expect(answer({ type: 'number', decimals: 2 }, '3.25').ok).toBe(true)
    expect(answer({ type: 'number', decimals: 2 }, '3.251').ok).toBe(false)
  })

  it('take a date with a time, and a from and a to', () => {
    expect(answer({ type: 'date', mode: 'datetime' }, '2026-12-10T14:30').ok).toBe(true)
    expect(answer({ type: 'date', mode: 'datetime' }, '2026-12-10').ok).toBe(false)
    expect(answer({ type: 'date', mode: 'datetime' }, '2026-12-10T24:00').ok).toBe(false)
    expect(answer({ type: 'date', mode: 'range' }, '2026-01-01/2026-03-31').ok).toBe(true)
    expect(answer({ type: 'date', mode: 'range' }, '2026-03-31/2026-01-01').ok).toBe(false)
    expect(answer({ type: 'date', mode: 'range' }, '2026-01-01').ok).toBe(false)
    expect(answer({ type: 'date' }, '2026-01-01/2026-03-31').ok).toBe(false)
  })

  it('hold a date between its earliest and latest, today given a day either side', () => {
    expect(answer({ type: 'date', earliest: '2026-01-01', latest: '2026-12-31' }, '2026-06-01').ok).toBe(true)
    expect(answer({ type: 'date', earliest: '2026-01-01' }, '2025-12-31').ok).toBe(false)
    expect(answer({ type: 'date', latest: '2026-12-31' }, '2027-01-01').ok).toBe(false)
    expect(answer({ type: 'date', earliest: 'today' }, '2026-12-09').ok).toBe(true)
    expect(answer({ type: 'date', earliest: 'today' }, '2026-12-08').ok).toBe(false)
    expect(answer({ type: 'date', latest: 'today' }, '2026-12-12').ok).toBe(false)
    expect(answer({ type: 'date', mode: 'range', earliest: '2026-01-01' }, '2025-12-01/2026-02-01').ok).toBe(false)
    expect(answer({ type: 'date', mode: 'datetime', latest: 'today' }, '2027-01-01T09:00').ok).toBe(false)
  })

  it('take several choices, kept once each in the field\'s order', () => {
    const several = { type: 'choice', options: ['Low', 'Medium', 'High'], multiple: true }
    expect(answer(several, 'High; Low; High')).toEqual({ ok: true, values: { f: 'Low; High' } })
    expect(answer(several, 'High;Sideways').ok).toBe(false)
    expect(answer({ type: 'choice', options: ['Low', 'High'] }, 'Low; High').ok).toBe(false)
  })
})

describe('shapeChange', () => {
  const saved: CategoryField[] = [
    { key: 'a', label: 'A', type: 'number', options: [], required: false },
    { key: 'b', label: 'B', type: 'date', options: [], required: false, mode: 'range' },
    { key: 'c', label: 'C', type: 'choice', options: ['X', 'Y'], required: false },
    { key: 'd', label: 'D', type: 'choice', options: ['X', 'Y'], required: false, multiple: true },
  ]

  it('lets a saved field be renamed, narrowed or reordered, and new fields be anything', () => {
    expect(shapeChange(saved, [{ ...saved[1] }, { ...saved[0], label: 'Amount', max: 9 }, { key: 'e', label: 'E', type: 'text', options: [], required: true }])).toBeNull()
  })

  it('lets one choice become several', () => {
    expect(shapeChange(saved, [{ ...saved[2], multiple: true }])).toBeNull()
  })

  it('refuses a new type, a new kind of date, or several going back to one', () => {
    expect(shapeChange(saved, [{ ...saved[0], type: 'text' }])).toContain('type')
    expect(shapeChange(saved, [{ ...saved[1], mode: undefined }])).toContain('kind of date')
    expect(shapeChange(saved, [{ ...saved[3], multiple: undefined }])).toContain('go back to one')
  })
})

describe('choice settings', () => {
  const sent = { key: 'risk', label: 'Risk', type: 'choice', options: ['High', 'Low'], required: false }
  it('keeps sorted, search and other with its limit', () => {
    const parsed = parseCategoryFields([{ ...sent, sorted: true, search: 'off', other: true, otherMaxLength: 20 }])
    expect(parsed.ok && parsed.fields[0]).toMatchObject({ sorted: true, search: 'off', other: true, otherMaxLength: 20 })
    expect(parseCategoryFields([{ ...sent, other: true, otherMaxLength: 500 }]).ok).toBe(false)
  })
  it('takes a typed answer only with other, and within its limit', () => {
    const plain: CategoryField = { ...sent, type: 'choice' }
    const other: CategoryField = { ...plain, other: true, otherMaxLength: 5 }
    expect(parseCustomValues([plain], { risk: 'Maybe' }).ok).toBe(false)
    expect(parseCustomValues([other], { risk: 'Maybe' })).toEqual({ ok: true, values: { risk: 'Maybe' } })
    expect(parseCustomValues([other], { risk: 'Perhaps' }).ok).toBe(false)
    expect(parseCustomValues([{ ...other, multiple: true }], { risk: 'Odd; Low' })).toEqual({ ok: true, values: { risk: 'Low; Odd' } })
    expect(parseCustomValues([{ ...other, multiple: true }], { risk: 'Odd; Else' }).ok).toBe(false)
  })
})

describe('more settings', () => {
  const text: CategoryField = { key: 'code', label: 'Code', type: 'text', options: [], required: false }
  const number: CategoryField = { key: 'fee', label: 'Fee', type: 'number', options: [], required: false }
  const date: CategoryField = { key: 'day', label: 'Day', type: 'date', options: [], required: false }
  it('keeps them through a save', () => {
    const parsed = parseCategoryFields([
      { ...text, unique: true, placeholder: 'AB-1', capitalise: 'upper' },
      { ...number, plain: true, step: 0.5, noNegative: true },
      { ...date, weekdays: [5, 1, 1], defaultToday: true },
      { key: 'span', label: 'Span', type: 'date', options: [], required: false, mode: 'range', maxRangeDays: 30 },
      { key: 'risk', label: 'Risk', type: 'choice', options: ['High'], required: false, pills: true, showWhen: { key: 'code', values: [] } },
    ])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.fields[0]).toMatchObject({ unique: true, placeholder: 'AB-1', capitalise: 'upper' })
    expect(parsed.fields[1]).toMatchObject({ plain: true, step: 0.5, noNegative: true })
    expect(parsed.fields[2]).toMatchObject({ weekdays: [1, 5], defaultToday: true })
    expect(parsed.fields[3]).toMatchObject({ maxRangeDays: 30 })
    expect(parsed.fields[4]).toMatchObject({ pills: true, showWhen: { key: 'code', values: [] } })
  })
  it('puts text in the capitals asked for', () => {
    expect(parseCustomValues([{ ...text, capitalise: 'upper' }], { code: 'ab-1' })).toEqual({ ok: true, values: { code: 'AB-1' } })
    expect(parseCustomValues([{ ...text, capitalise: 'title' }], { code: 'mary-jane mcDonald' })).toEqual({ ok: true, values: { code: 'Mary-Jane McDonald' } })
  })
  it('checks a number below zero, a day of the week and the length of a range', () => {
    expect(parseCustomValues([{ ...number, noNegative: true }], { fee: '-1' }).ok).toBe(false)
    // 2026-12-10 is a Thursday.
    expect(parseCustomValues([{ ...date, weekdays: [1, 2, 3, 4, 5] }], { day: '2026-12-10' }).ok).toBe(true)
    expect(parseCustomValues([{ ...date, weekdays: [1, 2, 3, 4, 5] }], { day: '2026-12-12' }).ok).toBe(false)
    const span: CategoryField = { ...date, mode: 'range', maxRangeDays: 7 }
    expect(parseCustomValues([span], { day: '2026-12-01/2026-12-08' }).ok).toBe(true)
    expect(parseCustomValues([span], { day: '2026-12-01/2026-12-09' }).ok).toBe(false)
  })
  it('asks a field only while the one it waits on has the answer', () => {
    const kind: CategoryField = { key: 'kind', label: 'Kind', type: 'choice', options: ['Fixed', 'Open'], required: false }
    const end: CategoryField = { ...date, required: true, showWhen: { key: 'kind', values: ['Fixed'] } }
    // Whichever comes first in the list.
    for (const fields of [[kind, end], [end, kind]]) {
      expect(parseCustomValues(fields, { kind: 'Open', day: '2026-12-10' })).toEqual({ ok: true, values: { kind: 'Open' } })
      expect(parseCustomValues(fields, { kind: 'Fixed' }).ok).toBe(false)
      expect(parseCustomValues(fields, { kind: 'Fixed', day: '2026-12-10' })).toEqual({ ok: true, values: { kind: 'Fixed', day: '2026-12-10' } })
      expect(parseCustomValues(fields, {})).toEqual({ ok: true, values: {} })
    }
  })
  it('refuses a rule on a field that is not there, or that goes round', () => {
    const a: CategoryField = { ...text, key: 'a', label: 'A', showWhen: { key: 'b', values: [] } }
    const b: CategoryField = { ...text, key: 'b', label: 'B', showWhen: { key: 'a', values: [] } }
    expect(showWhenRefusal([a])).not.toBeNull()
    expect(showWhenRefusal([a], [{ ...b, showWhen: undefined }])).toBeNull()
    expect(showWhenRefusal([a, b])).not.toBeNull()
  })
  it("takes a form's own field by its token, only where the form has it", () => {
    const vat: CategoryField = { ...text, key: 'vat', label: 'VAT', showWhen: { key: 'built-in:head-office', values: ['GB'] } }
    expect(parseCategoryFields([vat])).toMatchObject({ ok: true })
    expect(showWhenRefusal([vat], [], ['built-in:head-office'])).toBeNull()
    expect(showWhenRefusal([vat])).not.toBeNull()
    // Not passed, the built-in's answer is unknown and the field is simply shown.
    expect(parseCustomValues([vat], { vat: 'x' })).toEqual({ ok: true, values: { vat: 'x' } })
    expect(parseCustomValues([vat], { vat: 'x' }, undefined, { 'built-in:head-office': 'FR' })).toEqual({ ok: true, values: {} })
    expect(builtInShows(' GB ', ['GB'])).toBe(true)
    expect(builtInShows('Gb', ['GB'])).toBe(false)
    expect(builtInShows('', [])).toBe(false)
    expect(builtInShows('anything', [])).toBe(true)
  })
})

describe('a country field', () => {
  const country: CategoryField = { key: 'country', label: 'Country', type: 'country', options: [], required: false }

  it('is a field with no choices and none of the other types\' settings', () => {
    const parsed = parseCategoryFields([
      { key: 'country', label: 'Country', type: 'country', options: ['ZA'], required: true, help: 'Where it is registered.', default: 'za', multiple: true, unique: true, maxLength: 5 },
    ])
    expect(parsed).toEqual({
      ok: true,
      fields: [{ key: 'country', label: 'Country', type: 'country', options: [], required: true, help: 'Where it is registered.', default: 'ZA' }],
    })
    expect(storedFields([country])).toEqual([country])
  })

  it('refuses a default that is not a code', () => {
    expect(parseCategoryFields([{ key: 'country', label: 'Country', type: 'country', default: 'South Africa' }])).toEqual({
      ok: false,
      error: 'The default of "Country" doesn\'t fit it: "Country" must be a two-letter country code.',
    })
  })

  it('keeps a code in capitals and refuses anything else', () => {
    expect(parseCustomValues([country], { country: 'ZA' })).toEqual({ ok: true, values: { country: 'ZA' } })
    expect(parseCustomValues([country], { country: ' gb ' })).toEqual({ ok: true, values: { country: 'GB' } })
    expect(parseCustomValues([country], { country: '' })).toEqual({ ok: true, values: {} })
    for (const bad of ['ZAF', 'South Africa', 'Z', 'Z1']) {
      expect(parseCustomValues([country], { country: bad })).toEqual({ ok: false, error: '"Country" must be a two-letter country code.' })
    }
    expect(parseCustomValues([{ ...country, required: true }], {})).toEqual({ ok: false, error: '"Country" is required.' })
  })

  it('shows the fields that wait on its code', () => {
    const vat: CategoryField = { key: 'vat', label: 'VAT Number', type: 'text', options: [], required: true, showWhen: { key: 'country', values: ['ZA', 'gb'] } }
    expect(showWhenRefusal([country, vat])).toBeNull()
    expect(parseCustomValues([country, vat], { country: 'za' }).ok).toBe(false)
    expect(parseCustomValues([country, vat], { country: 'GB', vat: '123' })).toEqual({ ok: true, values: { country: 'GB', vat: '123' } })
    expect(parseCustomValues([country, vat], { country: 'FR', vat: '123' })).toEqual({ ok: true, values: { country: 'FR' } })
  })

  it('keeps its type once saved', () => {
    expect(shapeChange([country], [{ ...country, type: 'text' }])).toBe('"Country" is already saved as a country field, and its answers with it. Its type can\'t change.')
    expect(shapeChange([{ ...country, type: 'text' }], [country])).toBe('"Country" is already saved as a text field, and its answers with it. Its type can\'t change.')
  })
})
