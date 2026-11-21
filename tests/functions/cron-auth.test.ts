import { describe, expect, it } from 'vitest'
import { cronAuthorized } from '../../supabase/functions/_shared/cron-auth.ts'

describe('cronAuthorized', () => {
  it('lets in the caller that carries the secret', () => {
    expect(cronAuthorized('s3cret-value', 's3cret-value')).toBe(true)
  })

  it('refuses a wrong, shorter, longer or missing secret', () => {
    expect(cronAuthorized('s3cret-valuX', 's3cret-value')).toBe(false)
    expect(cronAuthorized('s3cret', 's3cret-value')).toBe(false)
    expect(cronAuthorized('s3cret-value-and-more', 's3cret-value')).toBe(false)
    expect(cronAuthorized(null, 's3cret-value')).toBe(false)
    expect(cronAuthorized('', 's3cret-value')).toBe(false)
  })

  it('refuses everyone while no secret is set, an empty one included', () => {
    expect(cronAuthorized('anything', undefined)).toBe(false)
    expect(cronAuthorized('', '')).toBe(false)
  })
})
