import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INDUSTRIES, PRIORITIES } from '../../supabase/functions/_shared/vocabularies.ts'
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
  parseRequired,
  parseLimits,
  storedLimits,
  standardOffer,
  limitsInForce,
  parseStandardAnswers,
  parseStandardSettings,
  parseRecordAnswers,
  standardShowWhenRefusal,
  storedSettings,
  shownStandard,
  teamOnlyKeys,
  standardFromRow,
  standardOn,
  standardToRow,
  BUILT_IN_FIELDS,
  MANDATORY_FIELDS,
  RECORD_CODE,
  STANDARD_FIELDS,
} from '../../supabase/functions/_shared/form-fields.ts'
import { takenAnswer } from '../../supabase/functions/_shared/form-field-sets.ts'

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

describe('where a unique answer must be unique', () => {
  const TEAM_ID = '11111111-1111-4111-8111-111111111111'
  const unique = (f: CategoryField): CategoryField => ({ ...f, unique: true })
  const asked = (fields: CategoryField[], scope?: Parameters<typeof takenAnswer>[5]) => {
    const calls: Record<string, unknown>[] = []
    const client = { rpc: (_fn: string, args: Record<string, unknown>) => (calls.push(args), Promise.resolve({ data: false, error: null })) }
    return takenAnswer(client as never, 'client', fields, { sector: 'Public', partner: 'AB-1' }, null, scope).then(() => calls)
  }

  it("takes a team's own fields as the team's", () => {
    expect(teamOnlyKeys(ORG, TEAM)).toEqual(['partner', 'fee'])
    expect(teamOnlyKeys(ORG, [{ ...TEAM[0], key: 'sector' }])).toEqual([])
  })

  it("checks a team's own field within the team, and the organisation's across it", async () => {
    const calls = await asked([unique(ORG[0]), unique(TEAM[0])], { teamId: TEAM_ID, teamKeys: teamOnlyKeys(ORG, TEAM) })
    expect(calls.map((c) => [c.p_key, c.p_team, c.p_category])).toEqual([['sector', null, null], ['partner', TEAM_ID, null]])
  })

  it('checks the whole organisation when told nothing, as before', async () => {
    const calls = await asked([unique(TEAM[0])])
    expect(calls).toEqual([{ p_where: 'client', p_key: 'partner', p_value: 'AB-1', p_self: null, p_team: null, p_category: null }])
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
    expect(parseOrganisationFields(ORG, ['partner'], 'client')).toEqual({ ok: true, fields: ORG, layout: [] })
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
    expect(parseOrganisationFields([wait('built-in:country', ['GB'])], [], 'client')).toMatchObject({ ok: true })
    expect(parseTeamFields([wait('built-in:type', ['Audit'])], ORG, 'engagement')).toMatchObject({ ok: true })
    expect(parseOrganisationFields([wait('built-in:name')], [], 'folder')).toMatchObject({ ok: true })
  })

  it('refuses one the form does not have, and any on a category', () => {
    const missing = { ok: false, error: '"VAT Number" is shown by a field that isn\'t on the form.' }
    expect(parseOrganisationFields([wait('built-in:type')], [], 'client')).toEqual(missing)
    // Industry is a standard field, but an engagement doesn't start with it.
    expect(parseTeamFields([wait('built-in:industry')], ORG, 'engagement')).toEqual(missing)
    // The short name and the description are gone.
    expect(parseOrganisationFields([wait('built-in:short-name')], [], 'client')).toEqual(missing)
    expect(parseOrganisationFields([wait('built-in:description')], [], 'engagement')).toEqual(missing)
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
    const fields = [{ key: 'vat', label: 'VAT Number', type: 'text', options: [], required: true, showWhen: { key: 'built-in:country', values: ['GB', 'IE'] } }] as CategoryField[]
    const gb = builtInAnswers('client', { 'country': 'GB' })
    expect(parseFormAnswers(fields, {}, {}, gb)).toEqual({ ok: false, error: '"VAT Number" is required.' })
    expect(parseFormAnswers(fields, { vat: '123' }, {}, gb)).toEqual({ ok: true, values: { vat: '123' } })
    // Hidden: not asked, and an answer sent is not kept.
    const fr = builtInAnswers('client', { 'country': 'FR' })
    expect(parseFormAnswers(fields, { vat: '123' }, {}, fr)).toEqual({ ok: true, values: {} })
    // Capitals count.
    expect(parseFormAnswers(fields, {}, {}, builtInAnswers('client', { 'country': 'gb' }))).toEqual({ ok: true, values: {} })
  })

  it('with no values named, shows for any answer the built-in has', () => {
    const fields = [{ key: 'ref-note', label: 'Reference Note', type: 'text', options: [], required: true, showWhen: { key: 'built-in:reference', values: [] } }] as CategoryField[]
    expect(parseFormAnswers(fields, {}, {}, builtInAnswers('engagement', { reference: '' }))).toEqual({ ok: true, values: {} })
    expect(parseFormAnswers(fields, {}, {}, builtInAnswers('engagement', { reference: 'R-1' }))).toEqual({ ok: false, error: '"Reference Note" is required.' })
  })

  it('a field waiting on one that waits on a built-in is hidden with it', () => {
    const fields = [
      { key: 'vat', label: 'VAT Number', type: 'text', options: [], required: false, showWhen: { key: 'built-in:country', values: ['GB'] } },
      { key: 'vat-note', label: 'VAT Note', type: 'text', options: [], required: true, showWhen: { key: 'vat', values: [] } },
    ] as CategoryField[]
    expect(parseOrganisationFields(fields, [], 'client')).toMatchObject({ ok: true })
    expect(parseFormAnswers(fields, { vat: '1', 'vat-note': 'x' }, {}, builtInAnswers('client', { 'country': 'FR' }))).toEqual({ ok: true, values: {} })
    expect(parseFormAnswers(fields, { vat: '1' }, {}, builtInAnswers('client', { 'country': 'GB' }))).toEqual({ ok: false, error: '"VAT Note" is required.' })
  })
})

describe('parseLayout', () => {
  it('takes the form own fields and its extra ones, each once', () => {
    expect(parseLayout(['built-in:name', 'sector', 'built-in:industry'], 'client', ['sector'])).toEqual({ ok: true, layout: ['built-in:name', 'sector', 'built-in:industry'] })
    expect(parseLayout(undefined, 'client', [])).toEqual({ ok: true, layout: [] })
    expect(parseLayout([], 'client', [])).toEqual({ ok: true, layout: [] })
  })
  it('refuses what the form does not have, twice over, or a category', () => {
    expect(parseLayout(['built-in:team'], 'folder', []).ok).toBe(false)
    expect(parseLayout(['gone'], 'client', ['sector']).ok).toBe(false)
    expect(parseLayout(['sector', 'sector'], 'client', ['sector']).ok).toBe(false)
    expect(parseLayout(['built-in:name'], 'category', []).ok).toBe(false)
    expect(parseLayout('built-in:name', 'client', []).ok).toBe(false)
  })
  it('refuses the fields Docket no longer has', () => {
    const gone = { ok: false, error: "The layout names a field the form doesn't have." }
    expect(parseLayout(['built-in:name', 'built-in:short-name'], 'client', [])).toEqual(gone)
    expect(parseLayout(['built-in:name', 'built-in:head-office'], 'client', [])).toEqual(gone)
    expect(parseLayout(['built-in:name', 'built-in:description'], 'engagement', [])).toEqual(gone)
  })
  it('takes any standard field on any of the three forms', () => {
    for (const kind of ['client', 'engagement', 'folder'] as const) {
      const tokens = BUILT_IN_FIELDS[kind].map((id) => `built-in:${id}`)
      expect(parseLayout(tokens, kind, [])).toEqual({ ok: true, layout: tokens })
    }
  })
  it('puts back a field the form always has when it is left out', () => {
    expect(parseLayout(['built-in:industry'], 'folder', [])).toEqual({ ok: true, layout: ['built-in:name', 'built-in:industry'] })
    expect(parseLayout(['sector', 'built-in:name', 'built-in:dates'], 'engagement', ['sector'])).toEqual({
      ok: true,
      layout: ['built-in:client', 'built-in:team', 'built-in:type', 'sector', 'built-in:name', 'built-in:dates'],
    })
  })
})

describe('the standard fields on a form', () => {
  it('starts each form with the fields it had, until a layout is saved', () => {
    expect(standardOn('client', [])).toEqual(['industry', 'country'])
    expect(standardOn('engagement', [])).toEqual(['country', 'reference', 'dates'])
    expect(standardOn('folder', [])).toEqual([])
    expect(standardOn('category', [])).toEqual([])
  })

  it('goes by the layout once there is one: a field can be added to another form or taken off', () => {
    // Industry on a folder.
    expect(standardOn('folder', ['built-in:name', 'built-in:industry'])).toEqual(['industry'])
    expect(builtInTokens('folder', ['built-in:name', 'built-in:industry'])).toEqual(['built-in:name', 'built-in:industry'])
    // Everything but the name taken off a client.
    expect(standardOn('client', ['built-in:name'])).toEqual([])
    expect(builtInTokens('client', ['built-in:name'])).toEqual(['built-in:name'])
    // The fields a form always has stay whatever a stored layout says.
    expect(builtInTokens('engagement', ['built-in:dates'])).toEqual(['built-in:client', 'built-in:name', 'built-in:team', 'built-in:type', 'built-in:dates'])
  })

  it('keeps every form its name, and an engagement its client, team and type', () => {
    expect(MANDATORY_FIELDS).toEqual({ client: ['name'], engagement: ['client', 'name', 'team', 'type'], folder: ['name'] })
    expect(STANDARD_FIELDS.map((f) => f.id)).toEqual(['industry', 'country', 'reference', 'dates', 'priority'])
  })

  describe('priority', () => {
    const layout = ['built-in:name', 'built-in:priority']

    it('is a choice of four, least first, with no limit to tell the app about', () => {
      expect(PRIORITIES).toEqual(['Low', 'Medium', 'Important', 'Urgent'])
      expect(STANDARD_FIELDS.find((f) => f.id === 'priority')).toEqual({ id: 'priority', label: 'Priority', type: 'choice', options: PRIORITIES })
      expect(standardOffer('priority', { industry: ['Banking'], country: ['ZA'] })).toEqual({})
    })

    it('is on no form until the organisation lays it out there, and then on any of the three', () => {
      for (const kind of ['client', 'engagement', 'folder'] as const) {
        expect(standardOn(kind, [])).not.toContain('priority')
        expect(parseLayout(layout, kind, [])).toMatchObject({ ok: true })
        expect(standardOn(kind, kind === 'engagement' ? ['built-in:client', ...layout] : layout)).toEqual(['priority'])
        expect(builtInTokens(kind, layout)).toContain('built-in:priority')
      }
      expect(BUILT_IN_FIELDS.folder).toContain('priority')
    })

    it('can be required only where it is on the form', () => {
      expect(parseRequired(['priority'], 'folder', layout)).toEqual({ ok: true, required: ['priority'] })
      expect(parseRequired(['priority'], 'folder', [])).toEqual({ ok: false, error: 'Only a standard field that is on the form can be required.' })
    })

    it('takes one of its four choices as written, and nothing else', () => {
      const save = (raw: unknown, required: string[] = []) => parseStandardAnswers('folder', layout, required, raw)
      for (const answer of PRIORITIES) expect(save({ priority: answer })).toEqual({ ok: true, values: { priority: answer } })
      expect(save({ priority: ' Urgent ' })).toEqual({ ok: true, values: { priority: 'Urgent' } })
      expect(save({})).toEqual({ ok: true, values: {} })
      for (const wrong of ['urgent', 'Critical', 'Low; Urgent']) {
        expect(save({ priority: wrong })).toEqual({ ok: false, error: '"Priority" must be one of: Low, Medium, Important, Urgent.' })
      }
      expect(save({ priority: 3 })).toEqual({ ok: false, error: '"Priority" has an answer of the wrong kind.' })
      expect(save({}, ['priority'])).toEqual({ ok: false, error: '"Priority" is required.' })
      // Off the form it is not read.
      expect(parseStandardAnswers('folder', [], [], { priority: 'Urgent' })).toEqual({ ok: true, values: {} })
    })

    it('can\'t be limited: only the country and the industry can', () => {
      expect(parseLimits({ priority: ['Low'] }, 'client')).toEqual({ ok: false, error: 'Only the country and the industry can be limited.' })
      expect(storedLimits({ priority: ['Low'] })).toEqual({ country: [], industry: [] })
      // A limit somehow stored for it holds nothing back.
      expect(parseStandardAnswers('folder', layout, [], { priority: 'Urgent' }, {}, { priority: ['Low'] })).toEqual({ ok: true, values: { priority: 'Urgent' } })
    })

    it('takes help, a default that is one of the four and a field to wait on, never an example', () => {
      const save = (raw: unknown) => parseStandardSettings(raw, 'folder', layout)
      expect(save({ priority: { help: 'How soon', default: 'Medium', showWhen: { key: 'built-in:name', values: [] } } })).toEqual({
        ok: true,
        settings: { priority: { help: 'How soon', default: 'Medium', showWhen: { key: 'built-in:name', values: [] } } },
      })
      expect(save({ priority: { default: 'Soon' } })).toEqual({
        ok: false,
        error: 'The default of "Priority" doesn\'t fit it: "Priority" must be one of: Low, Medium, Important, Urgent.',
      })
      expect(save({ priority: { placeholder: 'e.g. Low' } })).toEqual({ ok: false, error: '"Priority" isn\'t a text field, so it can\'t have an example.' })
    })

    it('is kept in the row\'s standard answers on all three, having no column of its own, and shown while on the form', () => {
      for (const kind of ['client', 'engagement', 'folder'] as const) {
        const row = standardToRow(kind, { priority: 'Important' })
        expect(row.standard).toEqual({ priority: 'Important' })
        expect(standardFromRow(kind, row)).toMatchObject({ priority: 'Important' })
        expect(shownStandard(kind, layout, { priority: 'Important' })).toEqual({ priority: 'Important' })
        expect(shownStandard(kind, [], { priority: 'Important' })).toEqual({})
      }
    })
  })

  it('makes required only a standard field that is on the form', () => {
    expect(parseRequired(undefined, 'client', [])).toEqual({ ok: true, required: null })
    expect(parseRequired(['country', 'industry'], 'client', [])).toEqual({ ok: true, required: ['industry', 'country'] })
    const off = { ok: false, error: 'Only a standard field that is on the form can be required.' }
    expect(parseRequired(['dates'], 'client', [])).toEqual(off)
    expect(parseRequired(['industry'], 'client', ['built-in:name'])).toEqual(off)
    expect(parseRequired(['name'], 'client', [])).toEqual(off)
    expect(parseRequired('industry', 'client', []).ok).toBe(false)
    expect(parseRequired(['industry'], 'category', []).ok).toBe(false)
  })
})

describe('parseStandardAnswers', () => {
  const client = (raw: unknown, required: string[] = [], layout: string[] = []) => parseStandardAnswers('client', layout, required, raw)

  it('keeps an answer to each field on the form, as text', () => {
    expect(client({ industry: 'Retail', country: 'za' })).toEqual({
      ok: true,
      values: { industry: 'Retail', country: 'ZA' },
    })
    expect(parseStandardAnswers('engagement', [], [], { reference: ' SOW-0042 ', dates: '2026-01-01/2026-12-31' })).toEqual({
      ok: true,
      values: { reference: 'SOW-0042', dates: '2026-01-01/2026-12-31' },
    })
  })

  it('needs none of them unless the form makes one required', () => {
    expect(client({})).toEqual({ ok: true, values: {} })
    expect(parseStandardAnswers('engagement', [], [], {})).toEqual({ ok: true, values: {} })
    expect(client({ country: 'ZA' }, ['industry'])).toEqual({ ok: false, error: '"Industry" is required.' })
    expect(parseStandardAnswers('engagement', [], ['dates'], { dates: ' ' })).toEqual({ ok: false, error: '"Dates" is required.' })
  })

  it('holds each answer to its type', () => {
    expect(client({ industry: 'Farming' })).toMatchObject({ ok: false, error: expect.stringMatching(/^"Industry" must be one of: Accounting, /) })
    expect(client({ country: 'ZAF' })).toEqual({ ok: false, error: '"Country" must be a two-letter country code.' })
    expect(client({ country: '1!' })).toEqual({ ok: false, error: '"Country" must be a two-letter country code.' })
    expect(client({ industry: 7 })).toEqual({ ok: false, error: '"Industry" has an answer of the wrong kind.' })
    const engagement = (raw: unknown) => parseStandardAnswers('engagement', [], [], raw)
    expect(engagement({ reference: 'x'.repeat(101) })).toEqual({ ok: false, error: '"Reference" must be 100 characters or fewer.' })
    expect(engagement({ dates: '2026-01-01' })).toEqual({ ok: false, error: '"Dates" must be a from and a to date.' })
    expect(engagement({ dates: 'garbage/2026-01-01' })).toEqual({ ok: false, error: '"Dates" must be a from and a to date.' })
    expect(engagement({ dates: '2026-02-01/2026-02-30' })).toEqual({ ok: false, error: '"Dates" must be a from and a to date.' })
    expect(engagement({ dates: '2026-12-31/2026-01-01' })).toEqual({ ok: false, error: '"Dates" can\'t end before it starts.' })
    expect(engagement({ dates: '2026-03-01/2026-03-01' })).toEqual({ ok: true, values: { dates: '2026-03-01/2026-03-01' } })
  })

  it('refuses standard that is not an object', () => {
    for (const raw of [null, 'x', [], 5]) expect(client(raw)).toEqual({ ok: false, error: 'standard must be an object of field ids and answers.' })
  })

  it('ignores an answer to a field that is off the form, and to one Docket no longer has', () => {
    // Dates and a reference are not on a client until its layout names them.
    expect(client({ industry: 'Retail', dates: 'garbage', reference: 'R-1', shortName: 'MB', 'short-name': 'MB', description: 'x' })).toEqual({
      ok: true,
      values: { industry: 'Retail' },
    })
    expect(parseStandardAnswers('folder', [], [], { industry: 'Retail' })).toEqual({ ok: true, values: {} })
  })

  it('takes a standard field on a form it was added to', () => {
    const layout = ['built-in:name', 'built-in:industry', 'built-in:dates']
    expect(parseStandardAnswers('folder', layout, [], { industry: 'Banking', dates: '2026-01-01/2026-03-31', country: 'ZA' })).toEqual({
      ok: true,
      values: { industry: 'Banking', dates: '2026-01-01/2026-03-31' },
    })
    expect(parseStandardAnswers('folder', layout, [], { industry: 'Farming' })).toMatchObject({ ok: false })
  })

  it('clears a field on the form that is left out, and keeps what is stored for one taken off', () => {
    const stored = { industry: 'Retail', country: 'ZA', reference: 'R-1' }
    // Only the name and the country are on the form now.
    expect(parseStandardAnswers('client', ['built-in:name', 'built-in:country'], [], {}, stored)).toEqual({
      ok: true,
      values: { industry: 'Retail', reference: 'R-1' },
    })
    expect(parseStandardAnswers('client', ['built-in:name', 'built-in:country'], [], { country: 'GB', industry: 'Banking' }, stored)).toEqual({
      ok: true,
      values: { industry: 'Retail', reference: 'R-1', country: 'GB' },
    })
  })

  it('shows only the answers to the fields on the form', () => {
    const all = { industry: 'Retail', country: 'ZA', reference: 'R-1' }
    expect(shownStandard('client', [], all)).toEqual({ industry: 'Retail', country: 'ZA' })
    expect(shownStandard('client', ['built-in:name', 'built-in:reference'], all)).toEqual({ reference: 'R-1' })
    expect(shownStandard('folder', [], all)).toEqual({})
  })
})

describe('the limits on the country and the industry', () => {
  it('reads the fields sent, tidied, and keeps the rest', () => {
    expect(parseLimits({ country: [' za', 'GB', 'ZA'], industry: ['Retail', 'Banking', 'Retail'] }, 'client')).toEqual({
      ok: true,
      // Countries in capitals, industries in the list's own order, each once.
      limits: { country: ['ZA', 'GB'], industry: ['Banking', 'Retail'] },
    })
    expect(parseLimits({ industry: [] }, 'folder')).toEqual({ ok: true, limits: { industry: [] } })
    expect(parseLimits({ country: null, industry: ['Mining'] }, 'engagement')).toEqual({ ok: true, limits: { industry: ['Mining'] } })
    expect(parseLimits({}, 'client')).toEqual({ ok: true, limits: {} })
  })

  it('is not sent when missing or null, on any form', () => {
    for (const kind of ['client', 'engagement', 'folder', 'category'] as const) {
      expect(parseLimits(undefined, kind)).toEqual({ ok: true, limits: null })
      expect(parseLimits(null, kind)).toEqual({ ok: true, limits: null })
    }
  })

  it('refuses what it can\'t keep', () => {
    const refused = (raw: unknown, error: string) => expect(parseLimits(raw, 'client')).toEqual({ ok: false, error })
    for (const raw of ['ZA', ['ZA'], 5, true]) refused(raw, 'limits must be an object of fields and what each offers.')
    refused({ reference: ['A'] }, 'Only the country and the industry can be limited.')
    refused({ country: ['ZA'], dates: [] }, 'Only the country and the industry can be limited.')
    refused({ country: 'ZA' }, 'The limit on "Country" must be a list of text.')
    refused({ country: ['ZA', 7] }, 'The limit on "Country" must be a list of text.')
    refused({ industry: { Banking: true } }, 'The limit on "Industry" must be a list of text.')
    refused({ country: ['ZA', 'ZAF'] }, '"ZAF" is not a country.')
    refused({ country: [''] }, '"" is not a country.')
    refused({ industry: ['Banking', 'Farming'] }, '"Farming" is not an industry.')
    refused({ industry: ['banking'] }, '"banking" is not an industry.')
    expect(parseLimits({ country: ['ZA'] }, 'category')).toEqual({ ok: false, error: "A category's form has no standard fields." })
  })

  it('reads what is stored, and nothing else', () => {
    expect(storedLimits({ country: ['ZA', 'GB'], industry: ['Retail', 'Banking', 'Gone'], reference: ['x'] })).toEqual({
      country: ['ZA', 'GB'],
      industry: ['Banking', 'Retail'],
    })
    for (const raw of [undefined, null, {}, [], 'x', { country: 'ZA', industry: null }]) expect(storedLimits(raw)).toEqual({ country: [], industry: [] })
  })

  it('tells the app what each offers, with and without a limit', () => {
    expect(standardOffer('industry', {})).toEqual({ options: [...INDUSTRIES], limitedTo: [], allOptions: [...INDUSTRIES] })
    expect(standardOffer('country', {})).toEqual({ options: [], limitedTo: [] })
    const limits = { country: ['ZA', 'GB'], industry: ['Banking', 'Retail'] }
    expect(standardOffer('industry', limits)).toEqual({ options: ['Banking', 'Retail'], limitedTo: ['Banking', 'Retail'], allOptions: [...INDUSTRIES] })
    expect(standardOffer('country', limits)).toEqual({ options: ['ZA', 'GB'], limitedTo: ['ZA', 'GB'] })
    expect(standardOffer('reference', limits)).toEqual({})
    // What a stored empty list reads as: no limit.
    expect(standardOffer('industry', { industry: [] }).options).toEqual([...INDUSTRIES])
  })

  const limits = { country: ['ZA', 'GB'], industry: ['Banking', 'Retail'] }
  const save = (raw: unknown, stored: Record<string, string> = {}, use: Record<string, readonly string[]> = limits) =>
    parseStandardAnswers('client', [], [], raw, stored, use)

  it('holds an answer to what is offered', () => {
    expect(save({ country: 'gb', industry: 'Retail' })).toEqual({ ok: true, values: { country: 'GB', industry: 'Retail' } })
    expect(save({ country: 'FR' })).toEqual({ ok: false, error: '"Country" must be one of the countries offered.' })
    expect(save({ industry: 'Mining' })).toEqual({ ok: false, error: '"Industry" must be one of the industries offered.' })
    // No answer is still no answer, and the other field is not held by this one's limit.
    expect(save({})).toEqual({ ok: true, values: {} })
    expect(save({ country: 'FR', industry: 'Retail' }, {}, { industry: ['Retail'] })).toMatchObject({ ok: true })
    expect(save({ country: 'FR', industry: 'Mining' }, {}, { country: [], industry: [] })).toMatchObject({ ok: true })
  })

  it('still says so when the answer is not a country or an industry at all', () => {
    expect(save({ country: 'FRA' })).toEqual({ ok: false, error: '"Country" must be a two-letter country code.' })
    expect(save({ industry: 'Farming' })).toMatchObject({ ok: false, error: expect.stringMatching(/^"Industry" must be one of: Accounting, /) })
  })

  it('lets a record keep the answer it had before the limit, and only that one', () => {
    const stored = { country: 'FR', industry: 'Mining' }
    expect(save({ country: 'FR', industry: 'Mining' }, stored)).toEqual({ ok: true, values: stored })
    expect(save({ country: 'fr', industry: 'Mining' }, stored)).toEqual({ ok: true, values: stored })
    expect(save({ country: 'DE', industry: 'Mining' }, stored)).toEqual({ ok: false, error: '"Country" must be one of the countries offered.' })
    expect(save({ country: 'FR', industry: 'Tourism' }, stored)).toEqual({ ok: false, error: '"Industry" must be one of the industries offered.' })
    expect(save({ country: 'ZA', industry: 'Banking' }, stored)).toEqual({ ok: true, values: { country: 'ZA', industry: 'Banking' } })
  })

  it('holds a folder and an engagement to the same limit, where the field is on the form', () => {
    expect(parseStandardAnswers('engagement', [], [], { country: 'FR' }, {}, limits)).toEqual({ ok: false, error: '"Country" must be one of the countries offered.' })
    expect(parseStandardAnswers('folder', ['built-in:name', 'built-in:industry'], [], { industry: 'Mining' }, {}, limits)).toMatchObject({ ok: false })
    // Off the form, it is not read at all.
    expect(parseStandardAnswers('folder', [], [], { industry: 'Mining', country: 'FR' }, {}, limits)).toEqual({ ok: true, values: {} })
  })

  it('gives way to the country lock', () => {
    // Locked, the organisation's country is the one saved, in the limit or not.
    expect(limitsInForce(limits, true)).toEqual({ country: [], industry: ['Banking', 'Retail'] })
    expect(limitsInForce(limits, false)).toEqual(limits)
    expect(save({ country: 'FR' }, {}, limitsInForce(limits, true))).toEqual({ ok: true, values: { country: 'FR' } })
    expect(save({ country: 'FR', industry: 'Mining' }, {}, limitsInForce(limits, true))).toMatchObject({ ok: false, error: '"Industry" must be one of the industries offered.' })
  })

  it('is kept on the organisation, and saved with the fields', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261212000003_standard_limits.sql', import.meta.url), 'utf8')
    expect(sql).toContain("add column standard_limits jsonb not null default '{}'::jsonb")
    expect(sql).toContain('set standard_limits = standard_limits || p_limits')
    expect(sql).not.toMatch(/drop (table|column)/i)
    // A client's industry is a database type, which has to know every industry the form offers.
    const first = readFileSync(new URL('../../supabase/migrations/20261031000002_clients_engagements_rate_cards.sql', import.meta.url), 'utf8')
    const had = /create type public\.industry as enum \(([^)]+)\)/.exec(first)![1].match(/'[^']+'/g)!.map((name) => name.slice(1, -1))
    const added = [...sql.matchAll(/alter type public\.industry add value if not exists '([^']+)';/g)].map((match) => match[1])
    expect([...had, ...added].sort()).toEqual([...INDUSTRIES].sort())
  })
})

describe('where a standard answer is kept', () => {
  it("uses the client's own columns, and `standard` for the rest", () => {
    const values = { industry: 'Retail', country: 'ZA', reference: 'R-1', dates: '2026-01-01/2026-03-31' }
    const row = standardToRow('client', values)
    expect(row).toEqual({
      industry: 'Retail',
      country_code: 'ZA',
      standard: { reference: 'R-1', dates: '2026-01-01/2026-03-31' },
    })
    expect(standardFromRow('client', row)).toEqual(values)
    // Nothing answered: no industry or country.
    expect(standardToRow('client', {})).toEqual({ industry: null, country_code: null, standard: {} })
    // The old contact columns are no longer read or written.
    expect(standardFromRow('client', { primary_contact_name: 'Ana', primary_contact_email: 'ana@meridian.example', standard: {} })).toEqual({})
  })

  it("keeps an engagement's dates as its two days", () => {
    const values = { reference: 'SOW-1', country: 'GB', dates: '2026-01-01/2026-03-31', industry: 'Banking' }
    const row = standardToRow('engagement', values)
    expect(row).toEqual({ reference: 'SOW-1', country_code: 'GB', start_date: '2026-01-01', end_date: '2026-03-31', standard: { industry: 'Banking' } })
    expect(standardFromRow('engagement', row)).toEqual(values)
    expect(standardToRow('engagement', {})).toEqual({ reference: '', country_code: null, start_date: null, end_date: null, standard: {} })
    expect(standardFromRow('engagement', { reference: '', country_code: null, start_date: null, end_date: null, standard: {} })).toEqual({})
  })

  it('keeps all of a folder in `standard`', () => {
    const values = { industry: 'Retail', dates: '2026-01-01/2026-03-31' }
    expect(standardToRow('folder', values)).toEqual({ standard: values })
    expect(standardFromRow('folder', { standard: values })).toEqual(values)
    expect(standardFromRow('folder', { standard: null })).toEqual({})
  })
})

describe('a field shown by a standard field', () => {
  const vat = [{ key: 'vat', label: 'VAT Number', type: 'text', options: [], required: true, showWhen: { key: 'built-in:industry', values: ['Banking'] } }] as CategoryField[]
  const onFolder = ['built-in:name', 'built-in:industry']

  it('may wait on one that the layout puts on the form, and not on one it leaves off', () => {
    const missing = { ok: false, error: '"VAT Number" is shown by a field that isn\'t on the form.' }
    expect(parseOrganisationFields(vat, [], 'folder')).toEqual(missing)
    expect(parseOrganisationFields(vat, [], 'folder', [...onFolder, 'vat'])).toMatchObject({ ok: true, layout: [...onFolder, 'vat'] })
    // Not sent, the layout already saved decides.
    expect(parseOrganisationFields(vat, [], 'folder', undefined, onFolder)).toMatchObject({ ok: true, layout: [] })
    // Taking the industry off a client is refused while a field waits on it.
    expect(parseOrganisationFields(vat, [], 'client')).toMatchObject({ ok: true })
    expect(parseOrganisationFields(vat, [], 'client', ['built-in:name', 'vat'])).toEqual(missing)
    expect(parseTeamFields(vat, [], 'folder', onFolder)).toMatchObject({ ok: true })
    expect(parseTeamFields(vat, [], 'folder')).toEqual(missing)
  })

  it('is asked only while the standard answer shows it', () => {
    expect(parseFormAnswers(vat, {}, {}, builtInAnswers('folder', { name: 'Tax', industry: 'Banking' }, onFolder))).toEqual({ ok: false, error: '"VAT Number" is required.' })
    expect(parseFormAnswers(vat, { vat: '1' }, {}, builtInAnswers('folder', { name: 'Tax', industry: 'Retail' }, onFolder))).toEqual({ ok: true, values: {} })
  })

  it('is simply shown once its standard field is taken off the form', () => {
    // No layout: a folder has no industry, so the rule has nothing to read.
    expect(builtInAnswers('folder', { name: 'Tax', industry: 'Retail' })).toEqual({ 'built-in:name': 'Tax' })
    expect(parseFormAnswers(vat, {}, {}, builtInAnswers('folder', { name: 'Tax', industry: 'Retail' }))).toEqual({ ok: false, error: '"VAT Number" is required.' })
  })
})

describe('a record code', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261212000001_standard_fields_and_codes.sql', import.meta.url), 'utf8')
  const alphabet = /substr\('([^']+)', 1 \+ floor\(random\(\) \* (\d+)\)::int, 1\)/.exec(sql)

  it('is its level and eight characters with no lookalikes', () => {
    expect(RECORD_CODE.test('L1-7KQ4M9XA')).toBe(true)
    expect(RECORD_CODE.test('L3-ZZZZ2222')).toBe(true)
    for (const bad of ['L4-7KQ4M9XA', 'L1-7KQ4M9X', 'L1-7KQ4M9XAB', 'L1-7KQ4M9X0', 'L1-7KQ4M9XO', 'L1-7KQ4M9X1', 'L1-7KQ4M9XI', 'L1-7KQ4M9XL', 'l1-7kq4m9xa', 'L17KQ4M9XA']) {
      expect(RECORD_CODE.test(bad)).toBe(false)
    }
  })

  it('is made by the database from that alphabet, every character of it reachable', () => {
    expect(alphabet).not.toBeNull()
    const [, letters, count] = alphabet!
    expect(letters).toMatch(/^[2-9A-HJKMNP-Z]+$/)
    expect(new Set(letters).size).toBe(letters.length)
    expect(letters).toHaveLength(31)
    expect(Number(count)).toBe(letters.length)
    expect(sql).toContain('from generate_series(1, 8)')
    // What the database makes is what the app is told to expect.
    for (const prefix of ['L1', 'L2', 'L3']) expect(RECORD_CODE.test(`${prefix}-${letters.slice(0, 8)}`)).toBe(true)
  })

  it('is unique on each table, set on insert and never changed', () => {
    for (const table of ['clients', 'engagements', 'document_folders']) {
      expect(sql).toContain(`create unique index ${table}_code on public.${table} (code);`)
      expect(sql).toMatch(new RegExp(`create trigger record_code before insert or update of code on public\\.${table}\\s+for each row execute function private\\.set_record_code\\('L[123]'\\);`))
    }
    expect(sql).toContain('new.code := old.code;')
  })

  it('drops nothing', () => {
    expect(sql).not.toMatch(/drop (column|table)/i)
  })
})

describe("a standard field's settings on a form", () => {
  // A client's form starts with industry and country; an engagement's with reference, country and dates.
  const save = (raw: unknown, kind: 'client' | 'engagement' | 'folder' | 'category' = 'client', layout: string[] = [], fields: CategoryField[] = ORG) =>
    parseStandardSettings(raw, kind, layout, fields)
  const no = (error: string) => ({ ok: false, error })

  it('keeps what is set, tidied, and leaves out what is empty', () => {
    expect(save({
      industry: { help: '  The main  one. ', default: 'Banking' },
      country: { default: 'za', showWhen: { key: 'built-in:reference', values: [] } },
      reference: { placeholder: 'e.g. SOW-104', help: '', default: ' R-1 ' },
    }, 'client', ['built-in:name', 'built-in:industry', 'built-in:country', 'built-in:reference'])).toEqual({
      ok: true,
      settings: {
        industry: { help: 'The main one.', default: 'Banking' },
        country: { default: 'ZA', showWhen: { key: 'built-in:reference', values: [] } },
        reference: { placeholder: 'e.g. SOW-104', default: 'R-1' },
      },
    })
    expect(save({ industry: {}, country: null })).toEqual({ ok: true, settings: {} })
  })

  it('not sent keeps what is saved', () => {
    expect(save(undefined)).toEqual({ ok: true, settings: null })
    expect(save(null)).toEqual({ ok: true, settings: null })
    expect(save(null, 'category')).toEqual({ ok: true, settings: null })
  })

  it('drops the settings of a field that is off the form, without a word', () => {
    // A client's form doesn't start with a reference, and this layout leaves the industry out.
    expect(save({ reference: { help: 'Ours.' }, industry: { help: 'Kept.' } })).toEqual({ ok: true, settings: { industry: { help: 'Kept.' } } })
    expect(save({ industry: { nonsense: true }, country: { help: 'Kept.' } }, 'client', ['built-in:name', 'built-in:country']))
      .toEqual({ ok: true, settings: { country: { help: 'Kept.' } } })
    expect(save({ reference: { help: 'Ours.' } }, 'client', ['built-in:name', 'built-in:reference'])).toEqual({ ok: true, settings: { reference: { help: 'Ours.' } } })
  })

  it('refuses a wrong shape, an unknown field and an unknown setting', () => {
    expect(save([])).toEqual(no('standardSettings must be an object of standard fields and their settings.'))
    expect(save('help')).toEqual(no('standardSettings must be an object of standard fields and their settings.'))
    expect(save({}, 'category')).toEqual(no("A category's form has no standard fields."))
    expect(save({ name: { help: 'x' } })).toEqual(no('"name" is not a standard field.'))
    expect(save({ industry: 'x' })).toEqual(no('The settings of "Industry" must be an object.'))
    expect(save({ industry: { unique: true } })).toEqual(no('"Industry" has no setting called "unique".'))
    expect(save({ industry: { help: 5 } })).toEqual(no('The help text of "Industry" must be text.'))
    expect(save({ industry: { help: 'x'.repeat(201) } })).toEqual(no('The help text of "Industry" can be at most 200 characters.'))
  })

  it('checks a default as an answer to its field', () => {
    expect(save({ industry: { default: 'Alchemy' } })).toMatchObject({ ok: false, error: expect.stringMatching(/^The default of "Industry" doesn't fit it: "Industry" must be one of: /) })
    expect(save({ country: { default: 'South Africa' } })).toEqual(no('The default of "Country" doesn\'t fit it: "Country" must be a two-letter country code.'))
    expect(save({ reference: { default: 'x'.repeat(101) } }, 'engagement')).toEqual(no('The default of "Reference" doesn\'t fit it: "Reference" must be 100 characters or fewer.'))
    expect(save({ country: { default: 7 } })).toEqual(no('The default of "Country" doesn\'t fit it: "Country" has an answer of the wrong kind.'))
    // The dates have none, not even today.
    expect(save({ dates: { default: 'today' } }, 'engagement')).toEqual(no('"Dates" can\'t have a default.'))
    expect(save({ dates: { default: '2026-01-01/2026-03-31' } }, 'engagement')).toEqual(no('"Dates" can\'t have a default.'))
  })

  it('takes an example on a text field only', () => {
    expect(save({ reference: { placeholder: 'e.g. SOW-104' } }, 'engagement')).toEqual({ ok: true, settings: { reference: { placeholder: 'e.g. SOW-104' } } })
    expect(save({ reference: { placeholder: 'e.g. SOW-104' } }, 'client', ['built-in:name', 'built-in:reference'])).toMatchObject({ ok: true })
    for (const [id, label] of [['industry', 'Industry'], ['country', 'Country']]) {
      expect(save({ [id]: { placeholder: 'e.g.' } })).toEqual(no(`"${label}" isn't a text field, so it can't have an example.`))
    }
    expect(save({ dates: { placeholder: 'e.g.' } }, 'engagement')).toEqual(no('"Dates" isn\'t a text field, so it can\'t have an example.'))
    expect(save({ reference: { placeholder: 'x'.repeat(101) } }, 'engagement')).toEqual(no('The example in "Reference" can be at most 100 characters.'))
    expect(save({ reference: { placeholder: 5 } }, 'engagement')).toEqual(no('The example in "Reference" must be text.'))
  })

  it('lets a field wait on a field the form always has, another standard field on it, or an extra field', () => {
    expect(save({ reference: { showWhen: { key: 'built-in:type', values: ['Audit', ' Audit ', 'Tax'] } } }, 'engagement'))
      .toEqual({ ok: true, settings: { reference: { showWhen: { key: 'built-in:type', values: ['Audit', 'Tax'] } } } })
    expect(save({ dates: { showWhen: { key: 'built-in:reference', values: [] } } }, 'engagement')).toMatchObject({ ok: true })
    expect(save({ industry: { showWhen: { key: 'sector', values: ['Private'] } } })).toMatchObject({ ok: true })
  })

  it('refuses a rule that names itself, nothing on the form, or goes round', () => {
    const when = (key: unknown, values: unknown = []) => ({ showWhen: { key, values } })
    expect(save({ industry: when('built-in:industry') })).toEqual(no('"Industry" can\'t be shown by that field.'))
    expect(save({ industry: when('Built In') })).toEqual(no('"Industry" can\'t be shown by that field.'))
    expect(save({ industry: { showWhen: 'country' } })).toEqual(no('"Industry" can\'t be shown by that field.'))
    expect(save({ industry: when('sector', Array.from({ length: 51 }, (_, n) => `v${n}`)) })).toEqual(no('"Industry" is shown by too many answers.'))
    const missing = no('"Industry" is shown by a field that isn\'t on the form.')
    // A client's form has no type, doesn't start with a reference, and a team's extra field doesn't count.
    expect(save({ industry: when('built-in:type') })).toEqual(missing)
    expect(save({ industry: when('built-in:reference') })).toEqual(missing)
    expect(save({ industry: when('partner') })).toEqual(missing)
    expect(save({ industry: when('built-in:country'), country: when('built-in:industry') })).toEqual(no('"Industry" is shown by a field that it shows itself.'))
    // Round through an extra field that waits on the standard one.
    const vat: CategoryField = { key: 'vat', label: 'VAT Number', type: 'text', options: [], required: false, showWhen: { key: 'built-in:country', values: ['GB'] } }
    expect(save({ country: when('vat') }, 'client', [], [vat])).toEqual(no('"Country" is shown by a field that it shows itself.'))
    expect(save({ industry: when('vat') }, 'client', [], [vat])).toMatchObject({ ok: true })
  })

  it('holds saved rules to the fields a later save leaves', () => {
    const settings = { industry: { showWhen: { key: 'sector', values: [] } } }
    expect(standardShowWhenRefusal('client', [], settings, ORG)).toBeNull()
    expect(standardShowWhenRefusal('client', [], settings, [])).toBe('"Industry" is shown by a field that isn\'t on the form.')
    // Off the form, a field's rule no longer matters.
    expect(standardShowWhenRefusal('client', ['built-in:name', 'built-in:country'], settings, [])).toBeNull()
  })

  it('reads what is stored forgivingly, for the fields on the form', () => {
    expect(storedSettings({
      industry: { help: 'One.', default: 'Banking', placeholder: '', showWhen: { key: 'sector', values: ['Private', 5] }, more: 1 },
      country: { help: 5, showWhen: { values: ['x'] } },
      reference: { help: 'Off this form.' },
    }, 'client', [])).toEqual({ industry: { help: 'One.', default: 'Banking', showWhen: { key: 'sector', values: ['Private'] } } })
    expect(storedSettings(null, 'client', [])).toEqual({})
    expect(storedSettings({ industry: { help: 'x' } }, 'category', [])).toEqual({})
  })
})

describe('a record checked against its whole form', () => {
  const vat: CategoryField = { key: 'vat', label: 'VAT Number', type: 'text', options: [], required: true, showWhen: { key: 'built-in:country', values: ['GB'] } }
  const sector: CategoryField = { key: 'sector', label: 'Sector', type: 'choice', options: ['Public', 'Private'], required: false }
  const check = (form: Parameters<typeof parseRecordAnswers>[1], standard: unknown, custom: unknown, stored = {}, own: Record<string, string> = { name: 'Acme' }, kind: 'client' | 'engagement' = 'client') =>
    parseRecordAnswers(kind, form, own, { standard, custom }, stored)
  const plain = { layout: [], required: [] }

  it('reads the standard and the extra answers together, and leaves alone the side not sent', () => {
    expect(check({ ...plain, fields: [sector] }, { country: 'za' }, { sector: 'Public', stray: 'x' }))
      .toEqual({ ok: true, standard: { country: 'ZA' }, custom: { sector: 'Public' } })
    expect(check({ ...plain, fields: [sector] }, undefined, { sector: 'Public' })).toEqual({ ok: true, standard: null, custom: { sector: 'Public' } })
    expect(check({ ...plain, fields: [sector] }, { country: 'ZA' }, undefined)).toEqual({ ok: true, standard: { country: 'ZA' }, custom: null })
    expect(check(plain, 'x', {})).toEqual({ ok: false, error: 'standard must be an object of field ids and answers.' })
    expect(check(plain, {}, 'x')).toEqual({ ok: false, error: 'custom must be an object of field keys and answers.' })
  })

  it('an extra field that waits on a standard field goes by the answer sent, or the one stored', () => {
    const form = { ...plain, fields: [vat] }
    expect(check(form, { country: 'GB' }, {})).toEqual({ ok: false, error: '"VAT Number" is required.' })
    expect(check(form, { country: 'FR' }, { vat: '123' })).toEqual({ ok: true, standard: { country: 'FR' }, custom: {} })
    expect(check(form, undefined, {}, { standard: { country: 'GB' } })).toEqual({ ok: false, error: '"VAT Number" is required.' })
    expect(check(form, undefined, { vat: '123' }, { standard: { country: 'FR' } })).toEqual({ ok: true, standard: null, custom: {} })
  })

  it('a hidden standard field is not required, and what is sent for it is neither checked nor kept', () => {
    const form = { layout: [], required: ['country', 'industry'], settings: { country: { showWhen: { key: 'built-in:industry', values: ['Banking'] } } } }
    expect(check(form, { industry: 'Banking' }, {})).toEqual({ ok: false, error: '"Country" is required.' })
    expect(check(form, { industry: 'Retail' }, {})).toEqual({ ok: true, standard: { industry: 'Retail' }, custom: {} })
    expect(check(form, { industry: 'Retail', country: 'Nowhere' }, {})).toEqual({ ok: true, standard: { industry: 'Retail' }, custom: {} })
    // Shown, it is checked as ever. Hidden, the answer it had is cleared.
    expect(check(form, { industry: 'Banking', country: 'Nowhere' }, {})).toEqual({ ok: false, error: '"Country" must be a two-letter country code.' })
    expect(check(form, { industry: 'Retail', country: 'ZA' }, {}, { standard: { industry: 'Banking', country: 'ZA' } }))
      .toEqual({ ok: true, standard: { industry: 'Retail' }, custom: {} })
  })

  it('a standard field waits on a field the form always has', () => {
    const form = { layout: [], required: ['reference'], settings: { reference: { showWhen: { key: 'built-in:type', values: ['Audit'] } } } }
    const own = (type: string) => ({ client: 'Acme', name: 'FY26', team: 'Assurance', type })
    expect(check(form, {}, {}, {}, own('Audit'), 'engagement')).toEqual({ ok: false, error: '"Reference" is required.' })
    expect(check(form, { reference: 'R-1' }, {}, {}, own('Audit'), 'engagement')).toEqual({ ok: true, standard: { reference: 'R-1' }, custom: {} })
    expect(check(form, { reference: 'R-1' }, {}, {}, own('Tax'), 'engagement')).toEqual({ ok: true, standard: {}, custom: {} })
  })

  it('a standard field waits on an extra field, sent or stored', () => {
    const form = { layout: [], required: ['industry'], settings: { industry: { showWhen: { key: 'sector', values: ['Private'] } } }, fields: [sector] }
    expect(check(form, {}, { sector: 'Private' })).toEqual({ ok: false, error: '"Industry" is required.' })
    expect(check(form, { industry: 'Banking' }, { sector: 'Public' })).toEqual({ ok: true, standard: {}, custom: { sector: 'Public' } })
    expect(check(form, {}, {})).toEqual({ ok: true, standard: {}, custom: {} })
    // Only the standard answers sent: the extra field's stored answer decides.
    expect(check(form, {}, undefined, { custom: { sector: 'Private' } })).toEqual({ ok: false, error: '"Industry" is required.' })
    expect(check(form, {}, undefined, { custom: { sector: 'Public' } })).toEqual({ ok: true, standard: {}, custom: null })
  })

  it('a stored answer the save did not send is never asked for or checked again', () => {
    // The sector became required and lost a choice since this client was saved.
    const now: CategoryField = { ...sector, options: ['Private'], required: true }
    expect(check({ ...plain, fields: [now] }, { country: 'ZA' }, undefined, { custom: { sector: 'Public' } })).toEqual({ ok: true, standard: { country: 'ZA' }, custom: null })
    expect(check({ layout: [], required: ['industry'], fields: [now] }, undefined, { sector: 'Private' })).toEqual({ ok: true, standard: null, custom: { sector: 'Private' } })
  })

  it('follows a chain across both kinds: hidden with what it waits on', () => {
    // VAT waits on the country, which waits on the sector.
    const form = { ...plain, settings: { country: { showWhen: { key: 'sector', values: ['Private'] } } }, fields: [sector, vat] }
    expect(check(form, { country: 'GB' }, { sector: 'Public', vat: '1' })).toEqual({ ok: true, standard: {}, custom: { sector: 'Public' } })
    expect(check(form, { country: 'GB' }, { sector: 'Private' })).toEqual({ ok: false, error: '"VAT Number" is required.' })
  })

  it('shows a field whose rule names one that has gone', () => {
    const form = { layout: [], required: ['industry'], settings: { industry: { showWhen: { key: 'gone', values: [] } } } }
    expect(check(form, {}, {})).toEqual({ ok: false, error: '"Industry" is required.' })
  })
})

describe('the standard settings migration', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261212000004_standard_settings.sql', import.meta.url), 'utf8')

  it('adds the column and one more defaulted parameter, and drops no column or table', () => {
    expect(sql).toContain("add column standard_settings jsonb not null default '{}'::jsonb")
    expect(sql).toContain('p_settings jsonb default null')
    expect(sql).toContain('standard_settings = coalesce(p_settings, public.form_field_sets.standard_settings)')
    expect(sql).not.toMatch(/drop (column|table)/i)
  })
})
