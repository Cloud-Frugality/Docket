import { describe, expect, it } from 'vitest'
// The REAL server module — _shared/rate-limit.ts has no imports of its own,
// so this suite exercises the exact file the functions deploy.
import { RATE_LIMIT_RESPONSE, takeDownloadToken, takeHeavyReadToken, takeRateLimitToken } from '../../supabase/functions/_shared/rate-limit.ts'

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

describe('the read buckets', () => {
  it('gives download links their own generous bucket per person', async () => {
    const calls: unknown[] = []
    expect(await takeDownloadToken(stubClient({ data: true }, calls), 'u1')).toBe(true)
    expect(calls).toEqual([
      ['rate_limit_take', { p_key: 'download:u1', p_capacity: 300, p_refill_per_sec: 5 }],
      ['rate_limit_take', { p_key: 'download-hour:u1', p_capacity: 1000, p_refill_per_sec: 1000 / 3600 }],
    ])
  })

  it('stops downloads at the hourly ceiling, and says so once an hour', async () => {
    // The burst bucket grants; the hourly one refuses; the flag bucket grants the first time only.
    const grants: Record<string, boolean[]> = { 'download:u1': [true, true], 'download-hour:u1': [false, false], 'download-flag:u1': [true, false] }
    const client = { rpc: (_: string, args: Record<string, unknown>) => Promise.resolve({ data: grants[args.p_key as string].shift(), error: null }) }
    let said = 0
    const say = () => { said++; return Promise.resolve() }
    expect(await takeDownloadToken(client, 'u1', say)).toBe(false)
    expect(await takeDownloadToken(client, 'u1', say)).toBe(false)
    expect(said).toBe(1)
  })

  it('gives the heavy reads another, apart from downloads and from changes', async () => {
    const calls: unknown[] = []
    expect(await takeHeavyReadToken(stubClient({ data: false }, calls), 'u1')).toBe(false)
    expect(calls).toEqual([['rate_limit_take', { p_key: 'read:u1', p_capacity: 60, p_refill_per_sec: 2 }]])
  })

  it('fails open like the rest', async () => {
    expect(await takeDownloadToken(stubClient({ error: { message: 'boom' } }), 'u1')).toBe(true)
    expect(await takeHeavyReadToken(stubClient({ error: { message: 'boom' } }), 'u1')).toBe(true)
  })
})
