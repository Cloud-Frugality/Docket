import { describe, expect, it } from 'vitest'
import type { CategoryField } from '../../supabase/functions/_shared/document-fields.ts'
import {
  effectiveFields,
  isFormKind,
  parseFormAnswers,
  parseLayout,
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
    expect(parseTeamFields(TEAM, ORG)).toEqual({ ok: true, fields: TEAM })
    expect(parseTeamFields([], ORG)).toEqual({ ok: true, fields: [] })
  })

  it("refuses a key or a name the organisation already has", () => {
    const sameKey = parseTeamFields([{ key: 'sector', label: 'Industry', type: 'text' }], ORG)
    expect(sameKey).toMatchObject({ ok: false, error: expect.stringMatching(/"Industry" uses the key "sector"/) })
    const sameName = parseTeamFields([{ key: 'industry', label: 'sector', type: 'text' }], ORG)
    expect(sameName).toMatchObject({ ok: false, error: expect.stringMatching(/already has a field named "sector"/) })
  })

  it("holds to a category field's own rules", () => {
    expect(parseTeamFields('nope', ORG).ok).toBe(false)
    expect(parseTeamFields([{ key: 'Bad Key', label: 'A', type: 'text' }], ORG).ok).toBe(false)
    expect(parseTeamFields([{ key: 'a', label: 'A', type: 'choice', options: [] }], ORG).ok).toBe(false)
  })
})

describe('parseOrganisationFields', () => {
  it('refuses a key a team already uses, and takes the rest', () => {
    expect(parseOrganisationFields(ORG, ['partner'])).toEqual({ ok: true, fields: ORG })
    expect(parseOrganisationFields([...ORG, { key: 'partner', label: 'Lead', type: 'text' }], ['partner'])).toMatchObject({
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
