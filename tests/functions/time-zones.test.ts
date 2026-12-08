import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TIME_ZONES } from '../../supabase/functions/_shared/vocabularies.ts'

describe('TIME_ZONES', () => {
  it('holds only zones the runtime knows', () => {
    for (const zone of TIME_ZONES) expect(() => new Intl.DateTimeFormat('en-GB', { timeZone: zone })).not.toThrow()
  })

  it('is the list the database checks', () => {
    const sql = readFileSync('supabase/migrations/20261208000004_more_time_zones.sql', 'utf8')
    const checked = [...sql.matchAll(/'([A-Za-z_/]+)'/g)].map(m => m[1])
    expect(checked.sort()).toEqual([...TIME_ZONES].sort())
  })
})
