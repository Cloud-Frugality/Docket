import { describe, expect, it } from 'vitest'
// The REAL server module — _shared/rate-limit.ts has no imports of its own,
// so this suite exercises the exact file the functions deploy.
import { RATE_LIMIT_RESPONSE, takeRateLimitToken } from '../../supabase/functions/_shared/rate-limit.ts'

function stubClient(result: { data?: unknown; error?: { message: string } }, calls: unknown[] = []) {
  return {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push([name, args])
      return Promise.resolve({ data: result.data ?? null, error: result.error ?? null })
    },
  }
}

describe('takeRateLimitToken', () => {
  it('passes the bucket parameters through to rate_limit_take', async () => {
    const calls: unknown[] = []
    await takeRateLimitToken(stubClient({ data: true }, calls), 'report:u1', 20, 20 / 60)
    expect(calls).toEqual([
      ['rate_limit_take', { p_key: 'report:u1', p_capacity: 20, p_refill_per_sec: 20 / 60 }],
    ])
  })

  it('allows when the bucket grants and denies when it refuses', async () => {
    expect(await takeRateLimitToken(stubClient({ data: true }), 'k', 1, 1)).toBe(true)
    expect(await takeRateLimitToken(stubClient({ data: false }), 'k', 1, 1)).toBe(false)
  })

  it('fails OPEN on an RPC error — availability beats the throttle', async () => {
    expect(await takeRateLimitToken(stubClient({ error: { message: 'boom' } }), 'k', 1, 1)).toBe(true)
  })

  it('treats a malformed grant as a denial, not an allowance', async () => {
    expect(await takeRateLimitToken(stubClient({ data: 'yes' }), 'k', 1, 1)).toBe(false)
  })

  it('serves the standard 429 payload', () => {
    expect(RATE_LIMIT_RESPONSE.status).toBe(429)
    expect(RATE_LIMIT_RESPONSE.error).toContain('Too many requests')
  })
})
