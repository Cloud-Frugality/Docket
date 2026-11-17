import { describe, expect, it } from 'vitest'
// The REAL server module, not a pinned copy: _shared/vocabularies.ts has no
// imports of its own, so the edge functions and this suite hold the same list.
import {
  DASHBOARD_LAYOUT_PREFIXES as SERVER_DASHBOARD_LAYOUT_PREFIXES,
  SYNCED_PREFERENCE_PREFIXES as SERVER_SYNCED_PREFERENCE_PREFIXES,
  ACCESS_ENTITIES as SERVER_ACCESS_ENTITIES,
  ACCESS_NO_OWN_ENTITIES as SERVER_ACCESS_NO_OWN_ENTITIES,
  ACCESS_READONLY_ENTITIES as SERVER_ACCESS_READONLY_ENTITIES,
  BROWSERS as SERVER_BROWSERS,
  BUG_LOCATIONS as SERVER_BUG_LOCATIONS,
  BUG_SEVERITIES as SERVER_BUG_SEVERITIES,
  DEFECT_TYPES as SERVER_DEFECT_TYPES,
  FEATURE_IMPACTS as SERVER_FEATURE_IMPACTS,
  FEATURE_STATUSES as SERVER_FEATURE_STATUSES,
  FEATURE_TYPES as SERVER_FEATURE_TYPES,
  INDUSTRIES as SERVER_INDUSTRIES,
  LANDING_ENTITY as SERVER_LANDING_ENTITY,
  LEVELS as SERVER_LEVELS,
  RESOURCE_ROLES as SERVER_RESOURCE_ROLES,
  TEAM_ROLES as SERVER_TEAM_ROLES,
  REGIONS as SERVER_REGIONS,
  CURRENCIES as SERVER_CURRENCIES,
  TIME_ZONES as SERVER_TIME_ZONES,
  DATE_FORMATS as SERVER_DATE_FORMATS,
  CURRENCY_SYMBOLS as SERVER_CURRENCY_SYMBOLS,
  inVocabulary,
  vocabularyError,
} from '../../supabase/functions/_shared/vocabularies.ts'
import { DASHBOARD_LAYOUT_PREFIXES, SYNCED_PREFERENCE_PREFIXES } from '../../src/lib/preference-keys'
import {
  ACCESS_ENTITIES,
  ACCESS_NO_OWN_ENTITIES,
  ACCESS_READONLY_ENTITIES,
  BROWSERS,
  BUG_LOCATIONS,
  BUG_SEVERITIES,
  DEFECT_TYPES,
  FEATURE_IMPACTS,
  FEATURE_STATUSES,
  FEATURE_TYPES,
  INDUSTRIES,
  LANDING_PAGES,
  LEVELS,
  RESOURCE_ROLES,
  TEAM_ROLES,
  REGIONS,
  CURRENCIES,
  TIME_ZONES,
  DATE_FORMATS,
  CURRENCY_SYMBOLS,
} from '../../src/lib/constants'

// The client offers these in dropdowns and the server rejects anything else,
// so the two lists drifting apart would either block a legitimate value or
// let an illegitimate one through. This is the guard that catches it.
describe('server vocabularies match the client', () => {
  it.each([
    // Which preferences may follow the user, and which can be published as
    // the default layout.
    ['SYNCED_PREFERENCE_PREFIXES', SERVER_SYNCED_PREFERENCE_PREFIXES, SYNCED_PREFERENCE_PREFIXES],
    ['DASHBOARD_LAYOUT_PREFIXES', SERVER_DASHBOARD_LAYOUT_PREFIXES, DASHBOARD_LAYOUT_PREFIXES],
    ['INDUSTRIES', SERVER_INDUSTRIES, INDUSTRIES],
    ['LEVELS', SERVER_LEVELS, LEVELS],
    ['RESOURCE_ROLES', SERVER_RESOURCE_ROLES, RESOURCE_ROLES],
    ['BUG_LOCATIONS', SERVER_BUG_LOCATIONS, BUG_LOCATIONS],
    ['DEFECT_TYPES', SERVER_DEFECT_TYPES, DEFECT_TYPES],
    ['BUG_SEVERITIES', SERVER_BUG_SEVERITIES, BUG_SEVERITIES],
    ['BROWSERS', SERVER_BROWSERS, BROWSERS],
    ['FEATURE_TYPES', SERVER_FEATURE_TYPES, FEATURE_TYPES],
    ['FEATURE_IMPACTS', SERVER_FEATURE_IMPACTS, FEATURE_IMPACTS],
    ['FEATURE_STATUSES', SERVER_FEATURE_STATUSES, FEATURE_STATUSES],
    ['ACCESS_ENTITIES', SERVER_ACCESS_ENTITIES, ACCESS_ENTITIES],
    ['ACCESS_READONLY_ENTITIES', SERVER_ACCESS_READONLY_ENTITIES, ACCESS_READONLY_ENTITIES],
    ['ACCESS_NO_OWN_ENTITIES', SERVER_ACCESS_NO_OWN_ENTITIES, ACCESS_NO_OWN_ENTITIES],
    ['TEAM_ROLES', SERVER_TEAM_ROLES, TEAM_ROLES],
    ['REGIONS', SERVER_REGIONS, REGIONS],
    ['CURRENCIES', SERVER_CURRENCIES, CURRENCIES],
    ['TIME_ZONES', SERVER_TIME_ZONES, TIME_ZONES],
    ['DATE_FORMATS', SERVER_DATE_FORMATS, DATE_FORMATS],
  ])('%s', (_name, server, client) => {
    expect([...server]).toEqual([...client])
  })

  it('CURRENCY_SYMBOLS match', () => {
    expect(SERVER_CURRENCY_SYMBOLS).toEqual(CURRENCY_SYMBOLS)
  })

  it('LANDING_ENTITY mirrors LANDING_PAGES path for path, entity for entity', () => {
    expect(Object.keys(SERVER_LANDING_ENTITY).sort()).toEqual(LANDING_PAGES.map((p) => p.path).sort())
    for (const page of LANDING_PAGES) {
      expect(SERVER_LANDING_ENTITY[page.path]).toBe(page.entity)
    }
  })
})

describe('inVocabulary', () => {
  it('accepts an exact value, trimmed', () => {
    expect(inVocabulary('Banking', INDUSTRIES)).toBe(true)
    expect(inVocabulary('  Banking  ', INDUSTRIES)).toBe(true)
  })

  it('rejects wrong casing, near misses and non-strings', () => {
    // The browser canonicalises casing before sending; the server does not guess.
    expect(inVocabulary('banking', INDUSTRIES)).toBe(false)
    expect(inVocabulary('Financial Services', INDUSTRIES)).toBe(false)
    expect(inVocabulary('', INDUSTRIES)).toBe(false)
    expect(inVocabulary(null, INDUSTRIES)).toBe(false)
    expect(inVocabulary(42, INDUSTRIES)).toBe(false)
  })
})

describe('vocabularyError', () => {
  it('names the offending value and the accepted set', () => {
    const message = vocabularyError('Industry', 'Financial Services', INDUSTRIES)
    expect(message).toContain('"Financial Services"')
    expect(message).toContain('Banking')
  })

  it('describes a blank without printing empty quotes', () => {
    expect(vocabularyError('Industry', '   ', INDUSTRIES)).toContain('An empty value')
  })
})
