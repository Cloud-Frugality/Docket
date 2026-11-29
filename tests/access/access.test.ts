// Who may see and change what, proved against the database of the test
// project. The expectations are a table (expectations.ts); the database is
// asked through the adapter (adapter.ts). Run with `npm run test:access`.

import { beforeAll, describe, expect, it } from 'vitest'
import { ask, editsFile, editsPlace, listsFile, seesFile, seesPlace, type Answers } from './adapter.ts'
import { lit, sql, SqlError } from './db.ts'
import { COLUMNS, DISAGREEMENTS, EXPECTED, expected } from './expectations.ts'
import { resetAndSeed } from './seed.ts'
import { FILES, ITEMS, PERSON_KEYS, PLACES, item, pathUp, person, personId, type Item, type PersonKey } from './world.ts'

const answers = new Map<PersonKey, Answers>()
const of = (who: PersonKey) => answers.get(who)!

beforeAll(async () => {
  await resetAndSeed()
  const places = PLACES.map((p) => ({ kind: p.kind as 'client' | 'engagement' | 'folder', id: p.id }))
  const files = FILES.map((f) => ({ record: f.record, id: f.id }))
  // One at a time: the Management API allows only a few calls at once.
  for (const who of PERSON_KEYS) answers.set(who, await ask(personId(who), places, files))
}, 600_000)

const sees = (who: PersonKey, it: Item) => (it.kind === 'file' ? seesFile(of(who), it.id) : seesPlace(of(who), it.id))
const edits = (who: PersonKey, it: Item) => (it.kind === 'file' ? editsFile(of(who), it.id) : editsPlace(of(who), it.id))
const hasLiveVersion = (file: Item) => file.versions.some((v) => !v.removed)

// The same facts the rules speak of, read from the world and not from the database.
const globalAdmin = (who: PersonKey) => person(who).role === 'Administrator' && !person(who).disabled
const inTeam = (who: PersonKey, it: Item) => it.team in person(who).teams
const adminOf = (who: PersonKey, it: Item) => globalAdmin(who) || person(who).teams[it.team] === 'team_admin'
const uploaded = (who: PersonKey, it: Item) => it.versions.some((v) => v.by === who)
const addedOn = (who: PersonKey, path: Item[]) => path.some((p) => who in p.added)
const sharedOn = (who: PersonKey, path: Item[]) =>
  path.some((p) => p.shares.some((s) => s.ends !== 'past' && (s.to === who || (s.to.startsWith('team ') && s.to.slice(5) in person(who).teams))))

describe('the table covers the world', () => {
  it('has a row for every item and no others', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(ITEMS.map((i) => i.key).sort())
  })
})

describe.each(COLUMNS)('%s', (who) => {
  for (const it_ of ITEMS) {
    const want = expected(it_.key, who)
    const known = DISAGREEMENTS.find((d) => d.who === who && d.item === it_.key)
    const title = `${it_.kind} ${it_.key} (${it_.name}): ${want.sees ? (want.canEdit ? 'sees and may change' : 'sees, view only') : 'no sign of it'}`
    const check = () => {
      const got = { sees: sees(who, it_), canEdit: edits(who, it_), ...(it_.kind === 'file' ? { listed: listsFile(of(who), it_.id) } : {}) }
      expect(got).toEqual({ ...want, ...(it_.kind === 'file' ? { listed: want.sees && hasLiveVersion(it_) } : {}) })
    }
    if (known) it.fails(`${title} [rules and SQL disagree: ${known.why}]`, check)
    else it(title, check)
  }

  it('each list of places returns exactly the places seen', () => {
    for (const kind of ['client', 'engagement', 'folder'] as const) {
      const seen = PLACES.filter((p) => p.kind === kind && seesPlace(of(who), p.id)).map((p) => p.id).sort()
      expect([...of(who).lists[kind]].sort()).toEqual(seen)
    }
  })

  it('the files counted on each client and engagement are the ones the table lists', () => {
    // As the facets count them: one for each file in the list.
    const count = (listed: (file: Item) => boolean) => {
      const counts: Record<string, number> = {}
      for (const file of FILES) {
        if (DISAGREEMENTS.some((d) => d.who === who && d.item === file.key)) continue
        if (listed(file)) counts[file.recordKey] = (counts[file.recordKey] ?? 0) + 1
      }
      return counts
    }
    expect(count((file) => listsFile(of(who), file.id))).toEqual(count((file) => expected(file.key, who).sees && hasLiveVersion(file)))
  })
})

describe('rules that hold over the whole world', () => {
  const everyone = COLUMNS
  const violations = (broken: (who: PersonKey, it: Item) => boolean) =>
    everyone.flatMap((who) => ITEMS.filter((it_) => broken(who, it_)).map((it_) => `${who} / ${it_.key}`))

  it('outside your teams you see only what you uploaded, are added to or are shared', () => {
    expect(violations((who, it_) =>
      sees(who, it_) && !globalAdmin(who) && !inTeam(who, it_) &&
      !uploaded(who, it_) && !addedOn(who, pathUp(it_)) && !sharedOn(who, pathUp(it_)))).toEqual([])
  })

  it('nothing at or under a lock is seen without being added at or below the lock', () => {
    expect(violations((who, it_) => {
      if (!sees(who, it_) || adminOf(who, it_) || uploaded(who, it_)) return false
      const path = pathUp(it_)
      // Every lock on the way up needs the person added somewhere from the item up to it.
      return path.some((lock, i) => lock.locked && !addedOn(who, path.slice(0, i + 1)))
    })).toEqual([])
  })

  it('a share never lets anyone change anything', () => {
    expect(violations((who, it_) =>
      edits(who, it_) && !adminOf(who, it_) && !inTeam(who, it_) && it_.versions[0]?.by !== who &&
      !pathUp(it_).some((p) => p.added[who] === 'edit'))).toEqual([])
  })

  it('a share that has run out opens nothing', () => {
    // Nora's share of Build and team A's of Beta Works both ended in 2020.
    for (const key of ['B2E1', 'B2F1', 'B2F2', 'spec', 'oldspec', 'notes']) expect(sees('nora', item(key)), key).toBe(false)
    for (const key of ['B2', 'B2E1', 'notes']) {
      for (const who of ['tara', 'mia', 'max', 'owen'] as const) expect(sees(who, item(key)), `${who} / ${key}`).toBe(false)
    }
  })

  it('nobody may change a file they are not given', () => {
    // Not for Documents Own: there the list is narrowed after the database answers.
    expect(violations((who, it_) => it_.kind === 'file' && !of(who).ownOnly && of(who).mayChange.has(it_.id) && !seesFile(of(who), it_.id))).toEqual([])
  })

  // Rules and SQL disagree. register_for gives a file's uploader the versions they
  // uploaded and not the others, so Mia has salary.pdf v1 without v2, Max v2 without
  // v1, and Lee lee-first.pdf v1 without v2; each row still says the file has 2 versions.
  it.fails('whoever sees a file sees every version of it, and no count says more', () => {
    expect(violations((who, it_) => {
      const given = of(who).files.get(it_.id)
      if (!given) return false
      const live = it_.versions.filter((v, i) => !v.removed && given.versions.includes(i + 1)).length
      return given.versions.length !== it_.versions.length || given.versionCount > live
    })).toEqual([])
  })
})

describe('dan, who is disabled', () => {
  it('is not a global admin any more: nothing of the teams he is not in', () => {
    for (const key of ['C1', 'C1E1', 'solo', 'B1', 'bintro', 'B2', 'notes']) expect(sees('dan', item(key)), key).toBe(false)
  })

  // Rules and SQL disagree, by design so far: a disabled person is turned away by
  // withAuthorizedCaller before any read, and the SQL does not look at their status,
  // so asked directly it still answers as for a member of team A.
  it.fails('gets nothing at all', () => {
    expect(ITEMS.filter((it_) => sees('dan', it_) || edits('dan', it_)).map((it_) => it_.key)).toEqual([])
  })
})

// Runs statements and always rolls them back: the block ends by raising what
// happened, which is also how the answer comes out.
async function tryAndRollBack(setup: string, attempt: string): Promise<string> {
  try {
    await sql(`
      do $$
      declare outcome text := 'done';
      begin
        ${setup}
        begin
          ${attempt}
        exception when others then outcome := 'refused: ' || sqlerrm;
        end;
        raise exception 'OUTCOME %', outcome;
      end $$;`)
  } catch (error) {
    if (error instanceof SqlError && error.message.includes('OUTCOME ')) return error.message.split('OUTCOME ')[1].split('\n')[0]
    throw error
  }
  throw new Error('The block did not roll back.')
}

describe('a held or retained file stays where it is', () => {
  const plan = item('plan')
  const move = `perform public.move_document_family(${lit(plan.id)}, 'engagement', 'engagement', ${lit(item('E3').id)}, null);`
  const toClient = `perform public.move_document_family(${lit(plan.id)}, 'engagement', 'client', ${lit(item('A1').id)}, null);`
  const set = (version: number, change: string) => `update public.engagement_documents set ${change} where id = ${lit(plan.versions[version - 1].id)};`

  it('moves when nothing holds it', async () => {
    expect(await tryAndRollBack('', move)).toBe('done')
    expect(await tryAndRollBack('', toClient)).toBe('done')
  })
  it('is refused when an old version is on hold', async () => {
    expect(await tryAndRollBack(set(1, 'on_hold = true'), move)).toMatch(/^refused: A held or retained file/)
    expect(await tryAndRollBack(set(1, 'on_hold = true'), toClient)).toMatch(/^refused: A held or retained file/)
  })
  it('is refused when an old version is still retained', async () => {
    expect(await tryAndRollBack(set(2, `retain_until = public.app_today() + 30`), move)).toMatch(/^refused: A held or retained file/)
  })
  it('is refused when the latest version is on hold', async () => {
    expect(await tryAndRollBack(set(3, 'on_hold = true'), move)).toMatch(/^refused: A held or retained file/)
  })
  it('moves once its retention has run out', async () => {
    expect(await tryAndRollBack(set(2, `retain_until = public.app_today() - 1`), move)).toBe('done')
  })
})

describe('a file under a held client or engagement is not deleted', () => {
  const hold = (table: string, key: string) => `update public.${table} set on_hold = true where id = ${lit(item(key).id)};`
  const clientFile = `delete from public.client_documents where family_id = ${lit(item('profile').id)};`
  const engagementFile = `delete from public.engagement_documents where family_id = ${lit(item('plan').id)};`

  it('goes when nothing is held', async () => {
    expect(await tryAndRollBack('', clientFile)).toBe('done')
    expect(await tryAndRollBack('', engagementFile)).toBe('done')
  })
  it("a held client keeps its own files and its engagements' files", async () => {
    expect(await tryAndRollBack(hold('clients', 'A1'), clientFile)).toMatch(/^refused: This document's client or engagement is on hold/)
    expect(await tryAndRollBack(hold('clients', 'A1'), engagementFile)).toMatch(/^refused: This document's client or engagement is on hold/)
  })
  it('a held engagement keeps its files, and its client’s own files still go', async () => {
    expect(await tryAndRollBack(hold('engagements', 'E1'), engagementFile)).toMatch(/^refused: This document's client or engagement is on hold/)
    expect(await tryAndRollBack(hold('engagements', 'E1'), clientFile)).toBe('done')
  })
  it('a held client or engagement is not deleted either', async () => {
    expect(await tryAndRollBack(hold('clients', 'A1'), `delete from public.clients where id = ${lit(item('A1').id)};`)).toMatch(/^refused: This client is on hold/)
    expect(await tryAndRollBack(hold('engagements', 'E1'), `delete from public.engagements where id = ${lit(item('E1').id)};`)).toMatch(/^refused: This engagement is on hold/)
  })
})
