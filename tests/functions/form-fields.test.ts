import { describe, expect, it } from 'vitest'
import type { CategoryField } from '../../supabase/functions/_shared/document-fields.ts'
import {
  effectiveFields,
  isFormKind,
  parseFormAnswers,
  parseLayout,
  builtInAnswers,
  builtInTokens,
  parseOrganisationFields,
  parseTeamFields,
} from '../../supabase/functions/_shared/form-fields.ts'

const ORG: CategoryField[] = [
  { key: 'sector', label: 'Sector', type: 'choice', options: ['Public', 'Private'], required: true },
  { key: 'year-end', label: 'Year End', type: 'date', options: [], required: false },
]
const TEAM: CategoryField[] = [
  { key: 'partner', label: 'Partner', type: 'text', options: [], required: false },
  { key: 'fee', label: 'Fee', type: 'number', options: [], required: true },
]

describe('isFormKind', () => {
  it('knows the four forms', () => {
    for (const kind of ['client', 'engagement', 'folder', 'category']) expect(isFormKind(kind)).toBe(true)
    expect(isFormKind('file')).toBe(false)
    expect(isFormKind(null)).toBe(false)
  })
})

describe('effectiveFields', () => {
  it("puts the organisation's fields first, then the team's", () => {
    expect(effectiveFields(ORG, TEAM).map((f) => f.key)).toEqual(['sector', 'year-end', 'partner', 'fee'])
    expect(effectiveFields(ORG, [])).toEqual(ORG)
    expect(effectiveFields([], TEAM)).toEqual(TEAM)
  })

  it("leaves out a team field whose key the organisation has since taken", () => {
    const clash = { ...TEAM[0], key: 'sector', label: 'Team Sector' }
    expect(effectiveFields(ORG, [clash, TEAM[1]]).map((f) => f.label)).toEqual(['Sector', 'Year End', 'Fee'])
  })
})

describe('parseTeamFields', () => {
  it('keeps fields that add to the organisation', () => {
    expect(parseTeamFields(TEAM, ORG, 'client')).toEqual({ ok: true, fields: TEAM })
    expect(parseTeamFields([], ORG, 'client')).toEqual({ ok: true, fields: [] })
  })

  it("refuses a key or a name the organisation already has", () => {
    const sameKey = parseTeamFields([{ key: 'sector', label: 'Industry', type: 'text' }], ORG, 'client')
    expect(sameKey).toMatchObject({ ok: false, error: expect.stringMatching(/"Industry" uses the key "sector"/) })
    const sameName = parseTeamFields([{ key: 'industry', label: 'sector', type: 'text' }], ORG, 'client')
    expect(sameName).toMatchObject({ ok: false, error: expect.stringMatching(/already has a field named "sector"/) })
  })

  it("holds to a category field's own rules", () => {
    expect(parseTeamFields('nope', ORG, 'client').ok).toBe(false)
    expect(parseTeamFields([{ key: 'Bad Key', label: 'A', type: 'text' }], ORG, 'client').ok).toBe(false)
    expect(parseTeamFields([{ key: 'a', label: 'A', type: 'choice', options: [] }], ORG, 'client').ok).toBe(false)
  })
})

describe('parseOrganisationFields', () => {
  it('refuses a key a team already uses, and takes the rest', () => {
    expect(parseOrganisationFields(ORG, ['partner'], 'client')).toEqual({ ok: true, fields: ORG })
    expect(parseOrganisationFields([...ORG, { key: 'partner', label: 'Lead', type: 'text' }], ['partner'], 'client')).toMatchObject({
      ok: false,
      error: expect.stringMatching(/A team already has a field with the key "partner"/),
    })
  })
})

describe('parseFormAnswers', () => {
  const fields = effectiveFields(ORG, TEAM)

  it('keeps answers to the fields and drops keys that are no field', () => {
    expect(parseFormAnswers(fields, { sector: 'Public', fee: 1500, partner: ' Ann ', stray: 'x' })).toEqual({
      ok: true,
      values: { sector: 'Public', fee: '1500', partner: 'Ann' },
    })
  })

  it("needs every required field, the organisation's and the team's", () => {
    expect(parseFormAnswers(fields, { fee: 10 })).toEqual({ ok: false, error: '"Sector" is required.' })
    expect(parseFormAnswers(fields, { sector: 'Public' })).toEqual({ ok: false, error: '"Fee" is required.' })
    expect(parseFormAnswers(fields, {})).toMatchObject({ ok: false })
  })

  it('refuses an answer of the wrong kind, naming the field', () => {
    expect(parseFormAnswers(fields, { sector: 'Public', fee: 'lots' })).toEqual({ ok: false, error: '"Fee" must be a number.' })
    expect(parseFormAnswers(fields, { sector: 'Other', fee: 1 })).toMatchObject({ ok: false, error: expect.stringMatching(/^"Sector" must be one of/) })
    expect(parseFormAnswers(fields, { sector: 'Public', fee: 1, 'year-end': '31/12' })).toEqual({ ok: false, error: '"Year End" must be a date.' })
    expect(parseFormAnswers(fields, { sector: 'Public', fee: 1, partner: true })).toEqual({ ok: false, error: '"Partner" has an answer of the wrong kind.' })
    expect(parseFormAnswers(fields, { sector: ['Public'], fee: 1 })).toMatchObject({ ok: false, error: expect.stringMatching(/^"Sector"/) })
  })

  it('refuses custom that is not an object', () => {
    for (const raw of [null, 'x', [], 5]) expect(parseFormAnswers(fields, raw)).toMatchObject({ ok: false })
  })

  it('keeps stored answers to fields that have since been removed, without checking them', () => {
    const stored = { sector: 'Private', 'old-field': 'kept', partner: 'Bob' }
    expect(parseFormAnswers(fields, { sector: 'Public', fee: 2 }, stored)).toEqual({
      ok: true,
      // Partner is today's field and was left out, so it is cleared; old-field is no field now and stays.
      values: { 'old-field': 'kept', sector: 'Public', fee: '2' },
    })
  })
})

describe('fields shown by a form\'s own field', () => {
  const wait = (key: string, values: string[] = []) => ({ key: 'vat', label: 'VAT Number', type: 'text', showWhen: { key, values } })

  it('lets a field wait on its form\'s own fields, the organisation\'s or a team\'s', () => {
    expect(parseOrganisationFields([wait('built-in:head-office', ['GB'])], [], 'client')).toMatchObject({ ok: true })
    expect(parseTeamFields([wait('built-in:type', ['Audit'])], ORG, 'engagement')).toMatchObject({ ok: true })
    expect(parseOrganisationFields([wait('built-in:name')], [], 'folder')).toMatchObject({ ok: true })
  })

  it('refuses one the form does not have, and any on a category', () => {
    const missing = { ok: false, error: '"VAT Number" is shown by a field that isn\'t on the form.' }
    expect(parseOrganisationFields([wait('built-in:type')], [], 'client')).toEqual(missing)
    expect(parseTeamFields([wait('built-in:industry')], ORG, 'engagement')).toEqual(missing)
    expect(parseOrganisationFields([wait('built-in:name')], [], 'category')).toEqual(missing)
    expect(parseTeamFields([wait('built-in:name')], ORG, 'category')).toEqual(missing)
    expect(parseOrganisationFields([wait('built-in:Name')], [], 'client')).toEqual({ ok: false, error: '"VAT Number" can\'t be shown by that field.' })
  })

  it('names each built-in by its token, trimmed, empty when not given', () => {
    expect(builtInTokens('folder')).toEqual(['built-in:name'])
    expect(builtInTokens('category')).toEqual([])
    expect(builtInAnswers('folder', { name: ' Tax ' })).toEqual({ 'built-in:name': 'Tax' })
    expect(builtInAnswers('client', { industry: 'Retail' })).toMatchObject({ 'built-in:industry': 'Retail', 'built-in:name': '' })
  })

  it('asks a waiting field only while the built-in answer shows it', () => {
    const fields = [{ key: 'vat', label: 'VAT Number', type: 'text', options: [], required: true, showWhen: { key: 'built-in:head-office', values: ['GB', 'IE'] } }] as CategoryField[]
    const gb = builtInAnswers('client', { 'head-office': 'GB' })
    expect(parseFormAnswers(fields, {}, {}, gb)).toEqual({ ok: false, error: '"VAT Number" is required.' })
    expect(parseFormAnswers(fields, { vat: '123' }, {}, gb)).toEqual({ ok: true, values: { vat: '123' } })
    // Hidden: not asked, and an answer sent is not kept.
    const fr = builtInAnswers('client', { 'head-office': 'FR' })
    expect(parseFormAnswers(fields, { vat: '123' }, {}, fr)).toEqual({ ok: true, values: {} })
    // Capitals count.
    expect(parseFormAnswers(fields, {}, {}, builtInAnswers('client', { 'head-office': 'gb' }))).toEqual({ ok: true, values: {} })
  })

  it('with no values named, shows for any answer the built-in has', () => {
    const fields = [{ key: 'ref-note', label: 'Reference Note', type: 'text', options: [], required: true, showWhen: { key: 'built-in:reference', values: [] } }] as CategoryField[]
    expect(parseFormAnswers(fields, {}, {}, builtInAnswers('engagement', { reference: '' }))).toEqual({ ok: true, values: {} })
    expect(parseFormAnswers(fields, {}, {}, builtInAnswers('engagement', { reference: 'R-1' }))).toEqual({ ok: false, error: '"Reference Note" is required.' })
  })

  it('a field waiting on one that waits on a built-in is hidden with it', () => {
    const fields = [
      { key: 'vat', label: 'VAT Number', type: 'text', options: [], required: false, showWhen: { key: 'built-in:head-office', values: ['GB'] } },
      { key: 'vat-note', label: 'VAT Note', type: 'text', options: [], required: true, showWhen: { key: 'vat', values: [] } },
    ] as CategoryField[]
    expect(parseOrganisationFields(fields, [], 'client')).toMatchObject({ ok: true })
    expect(parseFormAnswers(fields, { vat: '1', 'vat-note': 'x' }, {}, builtInAnswers('client', { 'head-office': 'FR' }))).toEqual({ ok: true, values: {} })
    expect(parseFormAnswers(fields, { vat: '1' }, {}, builtInAnswers('client', { 'head-office': 'GB' }))).toEqual({ ok: false, error: '"VAT Note" is required.' })
  })
})

describe('parseLayout', () => {
  it('takes the form own fields and its extra ones, each once', () => {
    expect(parseLayout(['built-in:name', 'sector', 'built-in:industry'], 'client', ['sector'])).toEqual({ ok: true, layout: ['built-in:name', 'sector', 'built-in:industry'] })
    expect(parseLayout(undefined, 'client', [])).toEqual({ ok: true, layout: [] })
  })
  it('refuses what the form does not have, twice over, or a category', () => {
    expect(parseLayout(['built-in:industry'], 'folder', []).ok).toBe(false)
    expect(parseLayout(['gone'], 'client', ['sector']).ok).toBe(false)
    expect(parseLayout(['sector', 'sector'], 'client', ['sector']).ok).toBe(false)
    expect(parseLayout(['built-in:name'], 'category', []).ok).toBe(false)
    expect(parseLayout('built-in:name', 'client', []).ok).toBe(false)
  })
})
