import { describe, expect, it } from 'vitest'
import {
  FALLBACK_LOCALE,
  effectiveCountry,
  effectiveCurrency,
  switchedOffError,
} from '../../supabase/functions/_shared/organisation-locale.ts'

const open = { ...FALLBACK_LOCALE, defaultCountryCode: 'ZA', defaultCurrency: 'ZAR' }
const locked = { ...open, lockCountry: true, lockCurrency: true }

describe('effectiveCountry', () => {
  it('keeps what was asked for while unlocked', () => {
    expect(effectiveCountry('GB', open)).toBe('GB')
  })

  it('saves the default whatever was asked for while locked', () => {
    expect(effectiveCountry('GB', locked)).toBe('ZA')
    expect(effectiveCountry('', locked)).toBe('ZA')
  })
})

describe('effectiveCurrency', () => {
  it('keeps what was asked for, or the default for nothing, while unlocked', () => {
    expect(effectiveCurrency('USD', open)).toBe('USD')
    expect(effectiveCurrency('', open)).toBe('ZAR')
  })

  it('saves the default while locked', () => {
    expect(effectiveCurrency('USD', locked)).toBe('ZAR')
  })

  it("leaves a team's blank (the organisation's) as blank", () => {
    expect(effectiveCurrency('', open, true)).toBe('')
    expect(effectiveCurrency('USD', open, true)).toBe('USD')
    expect(effectiveCurrency('USD', locked, true)).toBe('')
  })
})

describe('switchedOffError', () => {
  const noEngagements = { clientsEnabled: true, engagementsEnabled: false }
  const neither = { clientsEnabled: false, engagementsEnabled: false }
  it('lets anything through while both are on', () => {
    expect(switchedOffError(FALLBACK_LOCALE, { client: true, engagement: true })).toBeNull()
  })
  it('refuses an engagement once engagements are off, and still takes a client', () => {
    expect(switchedOffError(noEngagements, { client: true, engagement: true })).toMatch(/Engagements are switched off/)
    expect(switchedOffError(noEngagements, { client: true, engagement: false })).toBeNull()
  })
  it('refuses a client once clients are off', () => {
    expect(switchedOffError(neither, { client: true, engagement: false })).toMatch(/Clients are switched off/)
  })
  it('lets a record that names neither through', () => {
    expect(switchedOffError(neither, { client: false, engagement: false })).toBeNull()
  })
  it('refuses a folder once folders are off, and only then', () => {
    expect(switchedOffError(FALLBACK_LOCALE, { client: false, engagement: false, folder: true })).toBeNull()
    expect(switchedOffError({ ...FALLBACK_LOCALE, foldersEnabled: false }, { client: false, engagement: false, folder: true })).toMatch(/Folders are switched off/)
    expect(switchedOffError({ ...FALLBACK_LOCALE, foldersEnabled: false }, { client: true, engagement: true })).toBeNull()
  })
})
