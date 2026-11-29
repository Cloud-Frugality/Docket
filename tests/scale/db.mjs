// SQL against the test project, through the Management API. The scale harness
// loads and wipes a lot of data, so it refuses the live project and the old one.

const LIVE_REF = 'mdnvkqqcgxbueqfekigg'
const OLD_REF = 'ocesnkhpmoczwrodgwqe'

const ref = process.env.DOCKET_TEST_REF
if (!ref) throw new Error('DOCKET_TEST_REF is not set. It names the test project this may fill and wipe.')
if (ref === LIVE_REF || ref === OLD_REF) throw new Error('DOCKET_TEST_REF names the live or the old project. Refusing to run.')
if (!process.env.SUPABASE_ACCESS_TOKEN) throw new Error('SUPABASE_ACCESS_TOKEN is not set.')

/** Runs SQL as one transaction and returns its rows. */
export async function sql(query) {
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
    if (response.status === 429 && attempt < 8) {
      await new Promise((done) => setTimeout(done, 3000 * (attempt + 1)))
      continue
    }
    if (!response.ok) throw new Error(`SQL failed: HTTP ${response.status} ${text.slice(0, 2000)}`)
    return JSON.parse(text)
  }
}

// Every id the scale seed makes starts with this, well away from the access tests' ids.
export const PREFIX = '5ca1e000'
export const ours = (column) => `${column} between '${PREFIX}-0000-0000-0000-000000000000' and '${PREFIX}-ffff-ffff-ffff-ffffffffffff'`

const KINDS = { team: 1, person: 2, role: 3, client: 4, engagement: 5, folder: 6, family: 7, version: 8, access: 9, share: 'a' }
/** The id of the nth thing of a kind, as SQL over an integer expression. */
export const sid = (kind, n) => `('${PREFIX}-000${KINDS[kind]}-4000-8000-' || lpad(to_hex((${n})::bigint), 12, '0'))::uuid`
/** The same for one known number, as a plain string. */
export const idOf = (kind, n) => `${PREFIX}-000${KINDS[kind]}-4000-8000-${n.toString(16).padStart(12, '0')}`

export async function databaseMb() {
  const [row] = await sql('select pg_database_size(current_database()) as bytes')
  return Math.round(Number(row.bytes) / 1024 / 1024)
}
