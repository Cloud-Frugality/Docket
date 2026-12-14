// SQL against the test project, through the Management API. These tests wipe
// and rebuild data, so they refuse the live project and the old one outright.

const LIVE_REF = 'mdnvkqqcgxbueqfekigg'
const OLD_REF = 'ocesnkhpmoczwrodgwqe'

/** The test project's ref, or an error: never the live project nor the old one. */
export function testRef(): string {
  const ref = process.env.DOCKET_TEST_REF
  if (!ref) throw new Error('DOCKET_TEST_REF is not set. It names the test project these tests may wipe.')
  if (ref === LIVE_REF || ref === OLD_REF) throw new Error('DOCKET_TEST_REF names the live or the old project. Refusing to run.')
  if (!process.env.SUPABASE_ACCESS_TOKEN) throw new Error('SUPABASE_ACCESS_TOKEN is not set.')
  return ref
}

/** What a failed statement said, so a test can read why the database refused. */
export class SqlError extends Error {}

export type Row = Record<string, unknown>

/** Runs SQL as one transaction and returns its rows. */
export async function sql(query: string): Promise<Row[]> {
  const ref = testRef()
  // The API allows a handful of calls a second; wait and try again when it says so.
  for (let attempt = 0; ; attempt++) {
    let response
    try {
      response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      })
    } catch (error) {
      // The connection drops now and then: try again a few times.
      if (attempt >= 5) throw error
      await new Promise((done) => setTimeout(done, 3000))
      continue
    }
    const text = await response.text()
    if (response.status === 429 && attempt < 5) {
      await new Promise((done) => setTimeout(done, 2000 * (attempt + 1)))
      continue
    }
    if (!response.ok) {
      let message = text
      try {
        message = String(JSON.parse(text).message ?? text)
      } catch {
        // Not JSON: keep the text.
      }
      throw new SqlError(message)
    }
    return JSON.parse(text) as Row[]
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** An id as a SQL literal. Ids here are our own constants; this keeps a typo out of the SQL. */
export function lit(id: string): string {
  if (!UUID.test(id)) throw new Error(`Not an id: ${id}`)
  return `'${id}'::uuid`
}

/** A list of ids as a uuid[] literal. */
export function idList(ids: readonly string[]): string {
  return `array[${ids.map(lit).join(', ')}]::uuid[]`
}
