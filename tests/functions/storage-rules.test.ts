import { describe, expect, it } from 'vitest'
import * as s from '../../supabase/functions/_shared/storage-rules.ts'

const GB = s.GB
const facts = (over: Partial<s.StorageFacts> = {}): s.StorageFacts => ({
  used: 0, perPersonGb: 100, people: 5, adjustGb: 0, extraOn: false, extraMaxGb: 0, fullSince: null, ...over,
})
const now = new Date('2027-01-20T12:00:00Z')
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString()

describe('allowance', () => {
  it('is each person\'s share pooled, with Docket\'s adjustment', () => {
    expect(s.allowanceOf(facts())).toBe(500 * GB)
    expect(s.allowanceOf(facts({ adjustGb: 50 }))).toBe(550 * GB)
    expect(s.allowanceOf(facts({ people: 0, adjustGb: -50 }))).toBe(0)
  })

  it('is none on the organisation\'s own Supabase', () => {
    expect(s.allowanceOf(facts({ perPersonGb: null }))).toBeNull()
    expect(s.storageState(facts({ perPersonGb: null, used: 9e15 }), now).level).toBe('none')
    expect(s.mayAdd(facts({ perPersonGb: null, used: 9e15, fullSince: daysAgo(90) }), GB, now)).toEqual({ ok: true, startsGrace: false })
  })

  it('adds the extra storage only while it is on', () => {
    expect(s.limitOf(facts({ extraOn: false, extraMaxGb: 300 }))).toBe(500 * GB)
    expect(s.limitOf(facts({ extraOn: true, extraMaxGb: 300 }))).toBe(800 * GB)
  })
})

describe('storageState', () => {
  it('warns at 80 and 90 percent of the limit', () => {
    expect(s.storageState(facts({ used: 399 * GB }), now).level).toBe('ok')
    expect(s.storageState(facts({ used: 400 * GB }), now).level).toBe('nearly')
    expect(s.storageState(facts({ used: 450 * GB }), now).level).toBe('nearly_full')
  })

  it('says when bought extra storage is in use, and when that too is nearly gone', () => {
    expect(s.storageState(facts({ used: 520 * GB, extraOn: true, extraMaxGb: 300 }), now).level).toBe('extra')
    expect(s.storageState(facts({ used: 750 * GB, extraOn: true, extraMaxGb: 300 }), now).level).toBe('nearly_full')
  })

  it('counts the grace period from when it first went over', () => {
    const over = facts({ used: 501 * GB, fullSince: daysAgo(2) })
    expect(s.storageState(over, now)).toMatchObject({ level: 'grace', graceEnds: new Date(Date.parse(daysAgo(2)) + 14 * 86_400_000).toISOString() })
    expect(s.storageState({ ...over, fullSince: daysAgo(12) }, now).level).toBe('ending')
    expect(s.storageState({ ...over, fullSince: daysAgo(14) }, now).level).toBe('full')
  })

  it('is in its grace period from now when over with none started', () => {
    expect(s.storageState(facts({ used: 501 * GB }), now).level).toBe('grace')
  })
})

describe('mayAdd', () => {
  it('lets anything in while there is room', () => {
    expect(s.mayAdd(facts({ used: 499 * GB }), GB, now)).toEqual({ ok: true, startsGrace: false })
  })

  it('starts the grace period with the first upload over the limit', () => {
    expect(s.mayAdd(facts({ used: 499.5 * GB }), GB, now)).toEqual({ ok: true, startsGrace: true })
  })

  it('lets uploads in through the grace period, then stops them', () => {
    expect(s.mayAdd(facts({ used: 600 * GB, fullSince: daysAgo(13) }), GB, now)).toEqual({ ok: true, startsGrace: false })
    const stopped = s.mayAdd(facts({ used: 600 * GB, fullSince: daysAgo(14) }), GB, now)
    expect(stopped.ok).toBe(false)
    expect(stopped).toMatchObject({ error: expect.stringContaining('turn on extra storage') })
    expect(s.mayAdd(facts({ used: 900 * GB, extraOn: true, extraMaxGb: 300, fullSince: daysAgo(20) }), GB, now))
      .toMatchObject({ ok: false, error: expect.stringContaining('raise the extra storage') })
  })

  it('lets something in once there is room again, whatever the grace period said', () => {
    expect(s.mayAdd(facts({ used: 400 * GB, fullSince: daysAgo(30) }), GB, now)).toEqual({ ok: true, startsGrace: false })
  })

  it('never counts a negative size as making room', () => {
    expect(s.mayAdd(facts({ used: 600 * GB, fullSince: daysAgo(30) }), -200 * GB, now).ok).toBe(false)
  })
})

describe('extraMaxGb', () => {
  it('takes whole blocks of 100 GB', () => {
    expect(s.extraMaxGb(100)).toBe(100)
    expect(s.extraMaxGb(2500)).toBe(2500)
    for (const bad of [0, 50, 150, -100, 100.5, '100', null, s.EXTRA_MAX_GB + 100]) expect(s.extraMaxGb(bad)).toBeNull()
  })
})

describe('downloadPurpose', () => {
  it('keeps the known purposes and counts anything else as opened', () => {
    expect(s.downloadPurpose('drive')).toBe('drive')
    expect(s.downloadPurpose('preview')).toBe('preview')
    expect(s.downloadPurpose('steal')).toBe('open')
    expect(s.downloadPurpose(null)).toBe('open')
  })
})

describe('noticeDue', () => {
  it('emails each level once, on the way up', () => {
    expect(s.noticeDue('ok', null)).toBeNull()
    expect(s.noticeDue('nearly', null)).toBe('nearly')
    expect(s.noticeDue('nearly', 'nearly')).toBeNull()
    expect(s.noticeDue('nearly_full', 'nearly')).toBe('nearly_full')
    expect(s.noticeDue('nearly', 'nearly_full')).toBeNull()
    expect(s.noticeDue('full', 'grace')).toBe('full')
  })

  it('tells them extra storage is in use before it is nearly gone', () => {
    expect(s.noticeDue('extra', 'nearly')).toBe('extra')
    expect(s.noticeDue('nearly_full', 'extra')).toBe('nearly_full')
  })
})

describe('storageNotice', () => {
  it('says what is used against what may be, and the day uploads stop', () => {
    const state = s.storageState(facts({ used: 510 * GB, fullSince: daysAgo(1) }), now)
    const notice = s.storageNotice('grace', state, '2027-02-02 12:00')
    expect(notice?.subject).toBe('Docket storage is full')
    expect(notice?.text).toContain('510 GB of its 500 GB')
    expect(notice?.text).toContain('until 2027-02-02 12:00')
    expect(notice?.text).not.toMatch(/\u2014/)
  })

  it('writes sizes as people read them', () => {
    expect(s.sizeText(512_000_000)).toBe('512 MB')
    expect(s.sizeText(1.25 * GB)).toBe('1.3 GB')
    expect(s.sizeText(240 * GB)).toBe('240 GB')
    expect(s.sizeText(1500 * GB)).toBe('1.5 TB')
  })
})
