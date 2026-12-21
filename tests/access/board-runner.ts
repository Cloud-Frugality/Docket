// Runs the board function's own handlers, in this process, as one of the world's people. The people here
// have no password and sign-in needs a second factor, so no test can call the deployed function as them.
// What the function does once it knows who is calling is all in its handlers, which are plain functions of
// a context: the request, a service client and the caller. So the tests build that context as index.ts
// does (callerOf, the same READS and MUTATIONS tables) with a real service client on the test project, and
// everything from there down is the code and the database that run in production.
//
// Not run this way: index.ts itself. That is the sign-in check (the token, the second factor, a disabled
// person turned away), the organisation's Boards switch and the rate limits.

import { createClient } from '@supabase/supabase-js'
import { MUTATIONS, READS } from '../../supabase/functions/board_administration/actions.ts'
import { callerOf, type BoardContext } from '../../supabase/functions/board_administration/context.ts'
import { logAdminEvent } from '../../supabase/functions/_shared/admin-events.ts'
import type { BoardCaller } from '../../supabase/functions/_shared/boards.ts'
import type { ServiceClient } from '../../supabase/functions/_shared/service-client.ts'
import { testRef } from './db.ts'
import { personId, type PersonKey } from './world.ts'

export type Json = Record<string, unknown>

/** What a handler answered: its status and its JSON. */
export interface Answer {
  status: number
  body: Json
}

/**
 * The test project's service key: DOCKET_TEST_SERVICE_KEY when it is set, else asked of the Management API
 * with the same token the SQL goes through. It is never printed.
 */
async function serviceKey(ref: string): Promise<string> {
  if (process.env.DOCKET_TEST_SERVICE_KEY) return process.env.DOCKET_TEST_SERVICE_KEY
  const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` },
  })
  if (!response.ok) throw new Error(`Could not read the test project's keys (${response.status}). Set DOCKET_TEST_SERVICE_KEY instead.`)
  const keys = (await response.json()) as { name?: string; type?: string; api_key?: string }[]
  const key = keys.find((k) => k.name === 'service_role' && k.api_key) ?? keys.find((k) => k.type === 'secret' && k.api_key)
  if (!key?.api_key) throw new Error('The test project gave no service key. Set DOCKET_TEST_SERVICE_KEY.')
  return key.api_key
}

let client: Promise<ServiceClient> | null = null

/** A service client on the test project, made once. testRef refuses the live and the old project. */
function serviceClient(): Promise<ServiceClient> {
  client ??= (async () => {
    const ref = testRef()
    const made = createClient(`https://${ref}.supabase.co`, await serviceKey(ref), { auth: { persistSession: false, autoRefreshToken: false } })
    return made as unknown as ServiceClient
  })()
  return client
}

/** The same client, for the tests of other functions' handlers. */
export const testService = serviceClient

const callers = new Map<PersonKey, BoardCaller>()

/** The context a handler is given for a request by `who`, built as the function's entry builds it. */
async function contextFor(who: PersonKey, request: Request, payload: Json): Promise<BoardContext> {
  const service = await serviceClient()
  const callerId = personId(who)
  if (!callers.has(who)) callers.set(who, await callerOf(service, callerId))
  return {
    request,
    serviceClient: service,
    callerId,
    caller: callers.get(who)!,
    payload,
    history: (event) => logAdminEvent(service, { actor: callerId, ...event }),
  }
}

async function answerOf(response: Response): Promise<Answer> {
  return { status: response.status, body: (await response.json()) as Json }
}

const URL_OF = 'http://localhost/board_administration'

/** Makes a change as `who`: the handler MUTATIONS binds to `action`, with this payload. */
export async function act(who: PersonKey, action: string, payload: Json = {}): Promise<Answer> {
  const run = MUTATIONS[action]
  if (!run) throw new Error(`No such change: ${action}`)
  const request = new Request(URL_OF, { method: 'POST' })
  return answerOf(await run(await contextFor(who, request, { action, ...payload })))
}

/** Reads as `who`: the handler READS binds to `action`, with these query parameters. */
export async function read(who: PersonKey, action: string, query: Record<string, string> = {}): Promise<Answer> {
  const run = READS[action]
  if (!run) throw new Error(`No such read: ${action}`)
  const params = new URLSearchParams({ action, ...query })
  const request = new Request(`${URL_OF}?${params}`, { method: 'GET' })
  return answerOf(await run(await contextFor(who, request, {}), params))
}
