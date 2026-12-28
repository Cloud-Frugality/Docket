import { describe, expect, it } from 'vitest'
import { MAX_ALERT_RECIPIENTS, alertRefusal, byPerson, dailyCut, digestEmail, type DigestRow, fileLink, parseAlertInput, rosterTeams } from '../../supabase/functions/_shared/alerts.ts'

const PLACE = '11111111-1111-4111-8111-111111111111'
const PERSON = '22222222-2222-4222-8222-222222222222'

describe('parseAlertInput', () => {
  const good = { placeKind: 'folder', placeId: PLACE, recipientKind: 'person', recipientId: PERSON, changes: ['removed', 'added'], timing: 'daily' }

  it('takes an alert, its changes once each in the usual order', () => {
    expect(parseAlertInput({ ...good, changes: ['removed', 'added', 'added', 'nonsense'] })).toEqual({
      placeKind: 'folder', placeId: PLACE, recipients: [{ kind: 'person', id: PERSON }], changes: ['added', 'removed'], timing: 'daily',
    })
  })

  it('takes several recipients at once, each once', () => {
    const recipients = [{ kind: 'person', id: PERSON }, { kind: 'team', id: PLACE }, { kind: 'person', id: PERSON }]
    expect(parseAlertInput({ ...good, recipients })).toMatchObject({ recipients: [{ kind: 'person', id: PERSON }, { kind: 'team', id: PLACE }] })
    expect(parseAlertInput({ ...good, recipients: [] })).toHaveProperty('error')
    expect(parseAlertInput({ ...good, recipients: [{ kind: 'room', id: PERSON }] })).toHaveProperty('error')
    const many = Array.from({ length: MAX_ALERT_RECIPIENTS + 1 }, (_, i) => ({ kind: 'person', id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}` }))
    expect(parseAlertInput({ ...good, recipients: many })).toMatchObject({ error: expect.stringMatching(/or fewer/) })
  })

  it('sends right away when no timing is given', () => {
    const { timing: _, ...rest } = good
    expect(parseAlertInput(rest)).toMatchObject({ timing: 'now' })
  })

  it('refuses a place, recipient, change or timing that is not one', () => {
    expect(parseAlertInput({ ...good, placeKind: 'file' })).toHaveProperty('error')
    expect(parseAlertInput({ ...good, placeId: 'x' })).toHaveProperty('error')
    expect(parseAlertInput({ ...good, recipientKind: 'everyone' })).toHaveProperty('error')
    expect(parseAlertInput({ ...good, changes: [] })).toMatchObject({ error: expect.stringMatching(/at least one/) })
    expect(parseAlertInput({ ...good, timing: 'weekly' })).toHaveProperty('error')
  })
})

describe('alertRefusal', () => {
  it('lets anyone who sees a place alert themselves', () => {
    expect(alertRefusal({ self: true, seen: true, manages: false })).toBeNull()
  })
  it('keeps alerts for others to whoever manages the place', () => {
    expect(alertRefusal({ self: false, seen: true, manages: false })).toMatch(/for yourself/)
    expect(alertRefusal({ self: false, seen: true, manages: true })).toBeNull()
  })
  it('says nothing about a place the caller does not see', () => {
    expect(alertRefusal({ self: true, seen: false, manages: true })).toBe('Not found.')
  })
})

describe('dailyCut', () => {
  it('is today at seven in the zone once seven has come', () => {
    // 09:00 in Johannesburg (UTC+2) is 07:00 UTC; seven there was 05:00 UTC.
    expect(dailyCut(new Date('2026-12-02T07:00:00Z'), 'Africa/Johannesburg').toISOString()).toBe('2026-12-02T05:00:00.000Z')
  })
  it('is yesterday at seven before then', () => {
    expect(dailyCut(new Date('2026-12-02T04:59:00Z'), 'Africa/Johannesburg').toISOString()).toBe('2026-12-01T05:00:00.000Z')
  })
  it('follows a zone behind UTC, and falls back to UTC for one it does not know', () => {
    expect(dailyCut(new Date('2026-12-02T13:00:00Z'), 'America/New_York').toISOString()).toBe('2026-12-02T12:00:00.000Z')
    expect(dailyCut(new Date('2026-12-02T08:00:00Z'), 'Not/AZone').toISOString()).toBe('2026-12-02T07:00:00.000Z')
  })
})

const row = (over: Partial<DigestRow> = {}): DigestRow => ({
  person: PERSON, email: 'ann@example.com', person_name: 'Ann Lee', action: 'uploaded', change: 'added',
  file_name: 'Lease <draft>.pdf', actor_name: 'Bo Smith', happened_at: '2026-12-02T08:15:00Z',
  place_kind: 'folder', place_id: PLACE, place_name: 'Contracts', client_name: 'Northwind',
  record: 'engagement', record_id: PLACE, document_id: PERSON, ...over,
})

describe('digestEmail', () => {
  it('names the count and the place, escapes names, and links each file', () => {
    const email = digestEmail([row(), row({ action: 'removed', change: 'removed', file_name: 'Old.docx' })], 'now', 'UTC')
    expect(email.subject).toBe('Docket: 2 changes in Northwind: Contracts')
    expect(email.html).toContain('Lease &lt;draft&gt;.pdf')
    expect(email.html).not.toContain('<draft>')
    expect(email.html).toContain(fileLink(row()).replace(/&/g, '&amp;'))
    expect(email.text).toContain('Deleted: Old.docx, by Bo Smith')
  })

  it('says how many places when there are several, and calls a daily one a summary', () => {
    const email = digestEmail([row(), row({ place_id: PERSON, place_kind: 'client', place_name: 'Contoso' })], 'daily', 'UTC')
    expect(email.subject).toBe('Docket daily summary: 2 changes in 2 places')
  })
})

describe('byPerson', () => {
  it('keeps each person rows together, in order', () => {
    const other = '33333333-3333-4333-8333-333333333333'
    const grouped = byPerson([row({ file_name: 'a' }), row({ person: other }), row({ file_name: 'b' })])
    expect([...grouped.keys()]).toEqual([PERSON, other])
    expect(grouped.get(PERSON)?.map((r) => r.file_name)).toEqual(['a', 'b'])
  })
})

describe('a file moved out of a place', () => {
  it('is told to that place as moved away', () => {
    expect(digestEmail([row({ action: 'moved_away', change: 'changed' })], 'now', 'UTC').text).toContain('Moved away: Lease <draft>.pdf')
  })
})

describe('rosterTeams', () => {
  it("names only the members of the caller's own teams, so managing one place opens no other team's roster", () => {
    expect(rosterTeams(['tax', 'audit', 'hr'], { globalAdmin: false, teamIds: ['tax'] })).toEqual(['tax'])
    // Added to one folder with Can edit, in no team at all.
    expect(rosterTeams(['tax', 'audit'], { globalAdmin: false, teamIds: [] })).toEqual([])
  })

  it('names every team to a global admin', () => {
    expect(rosterTeams(['tax', 'audit'], { globalAdmin: true, teamIds: [] })).toEqual(['tax', 'audit'])
  })
})
