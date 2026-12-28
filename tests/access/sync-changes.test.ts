// The change feed (sync_changes) names only the places its reader sees, so a locked folder's id and when it is
// busy stay with the people it is open to.
import { beforeAll, describe, expect, it } from 'vitest'
import { lit, sql } from './db.ts'
import { resetAndSeed } from './seed.ts'
import { item, personId, teamId, type PersonKey } from './world.ts'

beforeAll(async () => { await resetAndSeed() }, 600_000)

async function mark(): Promise<string> {
  const [row] = await sql(`select public.sync_changes(null, null, 1) ->> 'latest' as latest`)
  return String(row.latest)
}

async function parentsFor(who: PersonKey, since: string): Promise<string[]> {
  const rows = await sql(`select l ->> 'parent_id' as parent
    from jsonb_array_elements(public.sync_changes(${since}, array[${lit(teamId('A'))}]::uuid[], 501, ${lit(personId(who))}) -> 'lines') l`)
  return rows.map((row) => String(row.parent))
}

const line = (action: string, parent: string) =>
  sql(`insert into public.sync_log (team_id, kind, item_id, action, parent_id) values (${lit(teamId('A'))}, 'file', gen_random_uuid(), ${lit(action)}, ${lit(parent)})`)

describe('the change feed', () => {
  it("leaves out a change in a locked folder for someone it isn't open to", async () => {
    const since = await mark()
    await line('changed', item('FL').id)
    expect(await parentsFor('mia', since)).not.toContain(item('FL').id)
    expect(await parentsFor('abby', since)).toContain(item('FL').id)
  })

  it('still names a folder the reader sees', async () => {
    const since = await mark()
    await line('changed', item('F1').id)
    expect(await parentsFor('mia', since)).toContain(item('F1').id)
  })

  it('keeps a move into a locked folder, so the reader reads everything again', async () => {
    const since = await mark()
    await line('moved', item('FL').id)
    expect(await parentsFor('mia', since)).toContain(item('FL').id)
  })
})
