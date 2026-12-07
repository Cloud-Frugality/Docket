import { describe, expect, it } from 'vitest'
// The REAL server rulebook: every path that writes an engagement or a client
// goes through these rules, team checks included.
import {
  switchedOffTypeRefusal,
  clientCreateError,
  clientDeleteError,
  clientDetailsError,
  duplicateNameError,
  entityDeactivateError,
  entityDeleteError,
  normalizeEntity,
  engagementArchiveError,
  engagementArchiveRefusal,
  engagementInputError,
  normalizeEngagementStatus,
  restoresClient,
} from '../../supabase/functions/_shared/engagement-rules.ts'

describe('restoresClient', () => {
  it('goes by Clients write, so Own restores only what the caller created', () => {
    expect(restoresClient(true, 2, false)).toBe(true)
    expect(restoresClient(true, 1, true)).toBe(true)
    expect(restoresClient(true, 1, false)).toBe(false)
    expect(restoresClient(true, 0, true)).toBe(false)
    expect(restoresClient(false, 2, true)).toBe(false)
  })
})

describe('normalizeEngagementStatus', () => {
  it('canonicalises case-insensitively', () => {
    expect(normalizeEngagementStatus('Active')).toBe('active')
    expect(normalizeEngagementStatus(' PROSPECTIVE ')).toBe('prospective')
  })

  it('rejects anything outside the vocabulary, the old five included', () => {
    expect(normalizeEngagementStatus('On-hold')).toBeNull()
    expect(normalizeEngagementStatus('Pipeline')).toBeNull()
    expect(normalizeEngagementStatus(undefined)).toBeNull()
  })
})

const valid = {
  engagementName: 'Managed Service Phase 2',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  countryCode: 'ZA',
  reference: 'SOW-0042',
  description: '',
}

describe('engagementInputError', () => {
  it('accepts a well-formed input', () => {
    expect(engagementInputError(valid)).toBeNull()
  })

  it('requires the name to say something and stay within the cap', () => {
    expect(engagementInputError({ ...valid, engagementName: '!!!' })).toContain('letter or number')
    expect(engagementInputError({ ...valid, engagementName: 'x'.repeat(201) })).toContain('too long')
  })

  it('caps the reference and description', () => {
    expect(engagementInputError({ ...valid, reference: 'x'.repeat(101) })).toContain('reference')
    expect(engagementInputError({ ...valid, description: 'x'.repeat(1001) })).toContain('description')
  })

  it('requires a two-letter country code', () => {
    expect(engagementInputError({ ...valid, countryCode: '1!' })).toContain('two letters')
    expect(engagementInputError({ ...valid, countryCode: 'ZAF' })).toContain('two letters')
  })

  it('requires real yyyy-MM-dd dates in order', () => {
    expect(engagementInputError({ ...valid, startDate: 'garbage' })).toContain('yyyy-MM-dd')
    expect(engagementInputError({ ...valid, endDate: '2026-02-30' })).toContain('yyyy-MM-dd')
    expect(engagementInputError({ ...valid, startDate: '2026-12-31', endDate: '2026-01-01' })).toContain(
      'cannot be before',
    )
  })
})

describe('clientDetailsError', () => {
  const details = { shortName: 'MB', primaryContactName: '', primaryContactEmail: '' }

  it('accepts blanks and a real email', () => {
    expect(clientDetailsError(details)).toBeNull()
    expect(clientDetailsError({ ...details, primaryContactEmail: 'ana@meridian.example' })).toBeNull()
  })

  it('refuses a bad email and over-long fields', () => {
    expect(clientDetailsError({ ...details, primaryContactEmail: 'not an email' })).toContain('email')
    expect(clientDetailsError({ ...details, shortName: 'x'.repeat(51) })).toContain('shortName')
  })
})

describe('team rules', () => {
  const nobody = { globalAdmin: false, teamIds: [], adminTeamIds: [] }
  const member = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] }
  const teamAdmin = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: ['t1'] }
  const global = { globalAdmin: true, teamIds: [], adminTeamIds: [] }

  it('lets a member of the team, or a global admin, add a client to it', () => {
    expect(clientCreateError(member, 't1')).toBeNull()
    expect(clientCreateError(member, 't2')).not.toBeNull()
    expect(clientCreateError(global, 't2')).toBeNull()
    expect(clientCreateError(nobody, 't1')).not.toBeNull()
  })

  it('keeps deleting a client to global admins', () => {
    expect(clientDeleteError(global)).toBeNull()
    expect(clientDeleteError(teamAdmin)).not.toBeNull()
  })

  it('lets only the owning team admin archive an engagement', () => {
    expect(engagementArchiveError(teamAdmin, 't1')).toBeNull()
    expect(engagementArchiveError(member, 't1')).not.toBeNull()
    expect(engagementArchiveError(teamAdmin, 't2')).not.toBeNull()
    expect(engagementArchiveError(global, 't2')).toBeNull()
  })
})

describe('engagementArchiveRefusal', () => {
  const member = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: [] }
  const teamAdmin = { globalAdmin: false, teamIds: ['t1'], adminTeamIds: ['t1'] }
  const global = { globalAdmin: true, teamIds: [], adminTeamIds: [] }
  const live = { teamId: 't1', canEdit: false, archived: false, clientArchived: false }

  it('lets whoever can edit it, its team admins and global admins archive it', () => {
    expect(engagementArchiveRefusal(member, { ...live, canEdit: true }, true)).toBeNull()
    expect(engagementArchiveRefusal(teamAdmin, live, true)).toBeNull()
    expect(engagementArchiveRefusal(global, live, true)).toBeNull()
    expect(engagementArchiveRefusal(member, live, true)?.status).toBe(403)
    expect(engagementArchiveRefusal(teamAdmin, { ...live, teamId: 't2' }, true)?.status).toBe(403)
  })

  it('archives a live one and restores an archived one, nothing else', () => {
    expect(engagementArchiveRefusal(global, { ...live, archived: true }, true)?.error).toBe('This engagement is already archived.')
    expect(engagementArchiveRefusal(global, live, false)?.error).toBe('This engagement is not archived.')
    expect(engagementArchiveRefusal(global, { ...live, archived: true }, false)).toBeNull()
  })

  it('brings one back only while its client is not archived', () => {
    expect(engagementArchiveRefusal(global, { ...live, archived: true, clientArchived: true }, false)?.status).toBe(400)
    // Archiving under an archived client is still allowed.
    expect(engagementArchiveRefusal(global, { ...live, clientArchived: true }, true)).toBeNull()
  })
})

describe('duplicateNameError', () => {
  it('names the clash plainly', () => {
    expect(duplicateNameError({ code: '23505', message: 'duplicate key value violates unique constraint "clients_team_name"' }))
      .toBe('A client of that name is already in this team.')
    expect(duplicateNameError({ code: '23505', message: 'duplicate key value violates unique constraint "engagements_client_name"' }))
      .toBe('An engagement of that name is already under this client.')
  })

  it('leaves every other error alone', () => {
    expect(duplicateNameError(null)).toBeNull()
    expect(duplicateNameError({ code: '23505', message: 'some_other_key' })).toBeNull()
    expect(duplicateNameError({ code: '23503', message: 'clients_team_name' })).toBeNull()
  })
})

describe('legal entities', () => {
  it('trims the details and upper-cases the country', () => {
    const result = normalizeEntity({ registeredName: ' Meridian Bank Ltd ', tradingName: 'Meridian', countryCode: 'za' })
    expect(result).toEqual({
      value: {
        registered_name: 'Meridian Bank Ltd',
        trading_name: 'Meridian',
        registration_number: '',
        tax_number: '',
        address_line_1: '',
        address_line_2: '',
        city: '',
        province: '',
        postal_code: '',
        country_code: 'ZA',
      },
    })
  })

  it('drops a trading name that only repeats the registered one', () => {
    const result = normalizeEntity({ registeredName: 'XYZ Ltd', tradingName: 'xyz ltd' })
    expect('value' in result && result.value.trading_name).toBe('')
  })

  it('refuses a missing name, a bad country and over-long numbers', () => {
    expect(normalizeEntity({ registeredName: '  ' })).toHaveProperty('error')
    expect(normalizeEntity({ registeredName: 'A', countryCode: 'ZAF' })).toHaveProperty('error')
    expect(normalizeEntity({ registeredName: 'A', taxNumber: 'x'.repeat(101) })).toHaveProperty('error')
  })

  it('will not switch off the default', () => {
    expect(entityDeactivateError(true, false)).not.toBeNull()
    expect(entityDeactivateError(false, false)).toBeNull()
    expect(entityDeactivateError(true, true)).toBeNull()
  })
})

describe('entityDeleteError', () => {
  const unused = { engagements: 0, teams: 0, people: 0 }
  it('lets an entity nothing names be deleted', () => {
    expect(entityDeleteError(false, unused)).toBeNull()
  })
  it('refuses the default', () => {
    expect(entityDeleteError(true, unused)).toMatch(/default/)
  })
  it('refuses one in use, naming what uses it', () => {
    expect(entityDeleteError(false, { ...unused, engagements: 2 })).toMatch(/engagements/)
    expect(entityDeleteError(false, { engagements: 0, teams: 1, people: 3 })).toMatch(/teams and people/)
  })
})

describe('addressBlock', () => {
  it('prints a line per part, the province and postal code together, and skips blanks', async () => {
    const { addressBlock } = await import('../../supabase/functions/_shared/engagement-rules.ts')
    expect(addressBlock({ line1: '1 Main Road', line2: '', city: 'Cape Town', province: 'Western Cape', postalCode: '8001' })).toBe(
      '1 Main Road\nCape Town\nWestern Cape 8001',
    )
    expect(addressBlock({ line1: '', line2: '', city: '', province: '', postalCode: '' })).toBe('')
  })
})

describe('switchedOffTypeRefusal', () => {
  it('lets an engagement keep a type that has since been switched off, but not take one afresh', () => {
    expect(switchedOffTypeRefusal(false, 'audit', 'audit')).toBeNull()
    expect(switchedOffTypeRefusal(false, 'audit', 'tax')).toMatch(/no longer in use/)
    expect(switchedOffTypeRefusal(false, 'audit', null)).toMatch(/no longer in use/)
    expect(switchedOffTypeRefusal(true, 'audit', null)).toBeNull()
  })
})
