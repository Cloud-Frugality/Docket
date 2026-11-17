import { describe, expect, it } from 'vitest'
import {
  EDIT_MODES,
  TEMPLATE_FIELD_TYPES,
  TEMPLATE_STATUSES,
  canSeeTemplate,
  changeSummary,
  extractPlaceholders,
  forkEditModeError,
  labelFromKey,
  normalizeFieldEdit,
  normalizeSections,
  normalizeTableConfig,
  publishBlockers,
  reconcileFields,
  templateEditError,
  defaultField,
  orderFieldKeys,
  type Section,
} from '../../supabase/functions/_shared/template-rules.ts'
import {
  EDIT_MODES as CLIENT_EDIT_MODES,
  TEMPLATE_FIELD_TYPES as CLIENT_FIELD_TYPES,
  TEMPLATE_STATUSES as CLIENT_STATUSES,
} from '../../src/lib/constants'

const section = (over: Partial<Section> = {}): Section => ({
  key: 'scope',
  title: 'Scope',
  body: '',
  edit_mode: 'open',
  default_included: true,
  include_if: null,
  ...over,
})

describe('vocabularies match the client', () => {
  it.each([
    ['TEMPLATE_FIELD_TYPES', TEMPLATE_FIELD_TYPES, CLIENT_FIELD_TYPES],
    ['EDIT_MODES', EDIT_MODES, CLIENT_EDIT_MODES],
    ['TEMPLATE_STATUSES', TEMPLATE_STATUSES, CLIENT_STATUSES],
  ])('%s', (_name, server, client) => {
    expect([...server]).toEqual([...client])
  })
})

describe('extractPlaceholders', () => {
  it('finds snake_case keys in order of first appearance, once each', () => {
    const sections = [
      section({ body: 'Dear {client_name}, from {start_date}.' }),
      section({ key: 'fees', body: '{rate_table} for {client_name}' }),
    ]
    expect(extractPlaceholders(sections)).toEqual(['client_name', 'start_date', 'rate_table'])
  })

  it('leaves anything else in braces alone', () => {
    expect(extractPlaceholders([section({ body: '{Client Name} {1st} { spaced } {ok_1}' })])).toEqual(['ok_1'])
  })
})

describe('labelFromKey', () => {
  it('title-cases the words', () => {
    expect(labelFromKey('contract_type')).toBe('Contract Type')
  })
})

describe('normalizeSections', () => {
  it('accepts a clean body and defaults default_included to true', () => {
    const result = normalizeSections([{ key: 'intro', title: 'Intro', body: 'Hi', edit_mode: 'locked' }])
    expect(result).toEqual({ ok: true, value: [section({ key: 'intro', title: 'Intro', body: 'Hi', edit_mode: 'locked' })] })
  })

  it('refuses bad keys, repeats, unknown modes and malformed conditions', () => {
    expect(normalizeSections([{ key: 'Bad Key', title: 'X', edit_mode: 'open' }]).ok).toBe(false)
    expect(normalizeSections([section(), section()]).ok).toBe(false)
    expect(normalizeSections([{ ...section(), edit_mode: 'free' }]).ok).toBe(false)
    expect(normalizeSections([{ ...section(), include_if: { field: 'x' } }]).ok).toBe(false)
    expect(normalizeSections('nope').ok).toBe(false)
  })
})

describe('normalizeTableConfig', () => {
  const columns = [
    { key: 'role', label: 'Role', type: 'select', source: 'rate_card_roles' },
    { key: 'rate', label: 'Rate', type: 'currency' },
    { key: 'unit', label: 'Unit', type: 'select', options: ['hour', 'day'] },
  ]

  it('keeps the spec example shape', () => {
    const result = normalizeTableConfig({ columns, allow_add_rows: true, min_rows: 1, show_totals: ['rate'] })
    expect(result.ok && result.value).toEqual({ columns, allow_add_rows: true, min_rows: 1, show_totals: ['rate'] })
  })

  it('refuses no columns, totals on text, and a select with nothing to offer', () => {
    expect(normalizeTableConfig({ columns: [] }).ok).toBe(false)
    expect(normalizeTableConfig({ columns, show_totals: ['unit'] }).ok).toBe(false)
    expect(normalizeTableConfig({ columns: [{ key: 'x', label: 'X', type: 'select' }] }).ok).toBe(false)
  })
})

describe('normalizeFieldEdit', () => {
  it('keeps options only on lists and config only on tables', () => {
    const text = normalizeFieldEdit('name', { label: 'Name', type: 'text', options: ['a'] })
    expect(text.ok && text.value.options).toEqual([])
    const list = normalizeFieldEdit('tier', { type: 'select', options: ['Gold', 'Gold', 'Silver'] })
    expect(list.ok && list.value.options).toEqual(['Gold', 'Silver'])
  })

  it('refuses an unknown type', () => {
    expect(normalizeFieldEdit('x', { type: 'colour' }).ok).toBe(false)
  })
})

describe('reconcileFields', () => {
  const existing = [
    { ...defaultField('client_name', 0), label: 'Client' },
    defaultField('old_field', 1),
  ]

  it('creates new placeholders, keeps known ones, and orphans the vanished', () => {
    const result = reconcileFields(existing, ['client_name', 'start_date'], {}, [])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map((f) => [f.key, f.is_orphaned])).toEqual([
      ['client_name', false],
      ['start_date', false],
      ['old_field', true],
    ])
    expect(result.value[0].label).toBe('Client')
  })

  it('deletes an orphan only when the author confirms it', () => {
    const result = reconcileFields(existing, ['client_name'], {}, ['old_field'])
    expect(result.ok && result.value.map((f) => f.key)).toEqual(['client_name'])
  })

  it('restores an orphan whose placeholder returns', () => {
    const orphaned = [{ ...defaultField('old_field', 0), is_orphaned: true }]
    const result = reconcileFields(orphaned, ['old_field'], {}, [])
    expect(result.ok && result.value[0].is_orphaned).toBe(false)
  })

  it('applies metadata edits, and creates nothing the body does not reference', () => {
    const result = reconcileFields(existing, ['client_name'], {
      client_name: { label: 'Client Legal Name', type: 'text', required: true },
      invented: { label: 'Nope' },
    }, [])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.find((f) => f.key === 'client_name')).toMatchObject({ label: 'Client Legal Name', required: true })
    expect(result.value.some((f) => f.key === 'invented')).toBe(false)
  })
})

describe('field order', () => {
  it('keeps saved fields in place and puts new ones after them', () => {
    const saved = new Map([['b', 0], ['a', 1]])
    expect(orderFieldKeys(['a', 'new', 'b'], saved, [])).toEqual(['b', 'a', 'new'])
  })

  it('follows an explicit order, with anything it leaves out after', () => {
    expect(orderFieldKeys(['a', 'b', 'c'], new Map(), ['c', 'a'])).toEqual(['c', 'a', 'b'])
  })

  it('is what reconcileFields writes as sort_order', () => {
    const result = reconcileFields([defaultField('a', 0), defaultField('b', 1)], ['a', 'b'], {}, [], ['b', 'a'])
    expect(result.ok && result.value.map((f) => [f.key, f.sort_order])).toEqual([['b', 0], ['a', 1]])
  })
})

describe('publishBlockers', () => {
  it('blocks orphans, unknown include-if fields, empty lists and an empty body', () => {
    expect(publishBlockers([], [])).toContain('The template has no sections.')
    const orphan = { ...defaultField('gone', 0), is_orphaned: true }
    expect(publishBlockers([section()], [orphan])[0]).toContain('{gone}')
    expect(publishBlockers([section({ include_if: { field: 'missing', equals: 'x' } })], []).length).toBe(1)
    expect(publishBlockers([section()], [{ ...defaultField('tier', 0), type: 'select' }]).length).toBe(1)
  })

  it('passes a clean draft', () => {
    expect(publishBlockers([section({ body: '{name}' })], [defaultField('name', 0)])).toEqual([])
  })
})

describe('changeSummary', () => {
  it('names the first version', () => {
    expect(changeSummary(null, { body: [section()], fields: [] })).toEqual(['First version.'])
  })

  it('lists sections and fields added, changed and removed', () => {
    const previous = { body: [section(), section({ key: 'fees', title: 'Fees' })], fields: [defaultField('a', 0)] }
    const next = {
      body: [section({ body: 'changed' }), section({ key: 'terms', title: 'Terms' })],
      fields: [{ ...defaultField('a', 0), required: true }, defaultField('b', 1)],
    }
    expect(changeSummary(previous, next)).toEqual([
      'Section changed: Scope',
      'Section added: Terms',
      'Section removed: Fees',
      'Field changed: A',
      'Field added: B',
    ])
  })

  it('notices the fields reordered', () => {
    const a = defaultField('a', 0)
    const b = defaultField('b', 1)
    expect(changeSummary({ body: [section()], fields: [a, b] }, { body: [section()], fields: [b, a] })).toEqual(['Fields reordered.'])
  })

  it('says when nothing changed', () => {
    const snap = { body: [section()], fields: [] }
    expect(changeSummary(snap, snap)).toEqual(['No changes since the last version.'])
  })
})

describe('forkEditModeError', () => {
  const before = [section({ edit_mode: 'locked' })]
  const after = [section({ edit_mode: 'open' })]

  it('stops a team admin unlocking a fork section', () => {
    expect(forkEditModeError(before, after, true, false)).not.toBeNull()
  })

  it('lets a global admin, and anyone on a non-fork', () => {
    expect(forkEditModeError(before, after, true, true)).toBeNull()
    expect(forkEditModeError(before, after, false, false)).toBeNull()
  })
})

describe('who may see and edit a template', () => {
  const member = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] }
  const teamAdmin = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: ['t1'] }
  const global = { globalAdmin: true, teamIds: [], adminTeamIds: [] }
  const org = { scope: 'organisation', team_id: null }
  const team1 = { scope: 'team', team_id: 't1' }
  const team2 = { scope: 'team', team_id: 't2' }

  it('shows organisation templates to all and team ones to the team', () => {
    expect(canSeeTemplate(member, org)).toBe(true)
    expect(canSeeTemplate(member, team1)).toBe(true)
    expect(canSeeTemplate(member, team2)).toBe(false)
    expect(canSeeTemplate(global, team2)).toBe(true)
  })

  it('lets team admins edit their team template and global admins any', () => {
    expect(templateEditError(teamAdmin, team1)).toBeNull()
    expect(templateEditError(member, team1)).not.toBeNull()
    expect(templateEditError(teamAdmin, team2)).not.toBeNull()
    expect(templateEditError(teamAdmin, org)).not.toBeNull()
    expect(templateEditError(global, org)).toBeNull()
  })
})
