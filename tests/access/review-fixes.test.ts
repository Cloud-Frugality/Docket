// What the December 2026 review changed about who may see or change what, run through the document function's
// own handlers on the test project, as board-runner.ts does for boards.
import { beforeAll, describe, expect, it } from 'vitest'
import { handleAccess, handleSetAccess } from '../../supabase/functions/document_administration/access.ts'
import { handleMoveFolder } from '../../supabase/functions/document_administration/folders.ts'
import { handleUrl } from '../../supabase/functions/document_administration/reads.ts'
import { handleMoveDocument, handleRenameDocument, type MutationContext } from '../../supabase/functions/_shared/document-actions.ts'
import { loadRouting } from '../../supabase/functions/_shared/approval-routing.ts'
import { loadReach, registerFor } from '../../supabase/functions/_shared/document-access-load.ts'
import { callerLevel, callerTeams } from '../../supabase/functions/_shared/permissions.ts'
import { saveApproverGroup } from '../../supabase/functions/team_administration/approvals.ts'
import type { TeamContext } from '../../supabase/functions/team_administration/context.ts'
import { testService, type Answer, type Json } from './board-runner.ts'
import { lit, sql } from './db.ts'
import { resetAndSeed } from './seed.ts'
import { item, otherId, personId, teamId, type PersonKey } from './world.ts'

const answered = async (response: Response): Promise<Answer> => ({ status: response.status, body: (await response.json()) as Json })
const post = () => new Request('http://localhost/document_administration', { method: 'POST' })

async function act(who: PersonKey, run: (ctx: MutationContext) => Promise<Response>, payload: Json): Promise<Answer> {
  const serviceClient = await testService()
  const callerId = personId(who)
  return answered(await run({
    serviceClient, callerId, request: post(), payload,
    caller: await callerTeams(serviceClient, callerId),
    readLevel: await callerLevel(serviceClient, callerId, 'Documents', 'read'),
  }))
}

async function reader(who: PersonKey) {
  const serviceClient = await testService()
  const callerId = personId(who)
  return { serviceClient, callerId, own: false, uploader: null, reach: await loadReach(serviceClient, callerId), teamId: null }
}

async function access(who: PersonKey, key: string): Promise<Json> {
  const it = item(key)
  const params = new URLSearchParams({ kind: it.kind, id: it.id, record: it.record })
  const r = await reader(who)
  const answer = await answered(await handleAccess(r, post(), params, await callerTeams(r.serviceClient, r.callerId)))
  expect(answer.status).toBe(200)
  return answer.body.access as Json
}

const save = (who: PersonKey, key: string, restricted: boolean, people: Json[], stamp?: unknown) =>
  act(who, handleSetAccess, { kind: item(key).kind, id: item(key).id, record: item(key).record, restricted, people, ...(stamp === undefined ? {} : { stamp }) })
const latest = (key: string) => item(key).versions.at(-1)!.id
const wide = async (query: string) => { await sql(query) }

beforeAll(async () => { await resetAndSeed() }, 600_000)

describe('the uploader of a file', () => {
  it('manages who has access to it while they can edit it', async () => {
    expect((await access('mia', 'plan')).canEdit).toBe(true)
  })

  it("doesn't once they have left the team", async () => {
    const saved = await save('lee', 'lee1', true, [{ personId: personId('lee'), canEdit: true }])
    expect(saved.status).toBeGreaterThanOrEqual(400)
  })

  it("doesn't inside a folder an admin restricted, even added to it", async () => {
    await wide(`insert into public.document_access (folder_id, profile_id, can_edit) values (${lit(item('FL').id)}, ${lit(personId('max'))}, true)`)
    expect((await access('max', 'inner')).canEdit).toBe(false)
    expect((await save('max', 'inner', false, [{ teamId: teamId('B'), canEdit: true }])).status).toBe(403)
  })
})

describe('giving Can view', () => {
  it('is refused where it would take editing away, naming who', async () => {
    const saved = await save('mia', 'A1', false, [{ personId: personId('nora') }, { personId: personId('max') }])
    expect(saved).toMatchObject({ status: 403, body: { error: expect.stringContaining('Max') } })
    // Ben can edit scope through his own row; a row for his team goes by his own, so nobody loses anything.
    expect((await save('mia', 'A1', false, [{ personId: personId('nora') }, { personId: personId('ben') }])).status).toBe(200)
  })

  it('is allowed for an admin', async () => {
    expect((await save('tara', 'E3', false, [{ personId: personId('max') }])).status).toBe(200)
    await wide(`delete from public.document_access where engagement_id = ${lit(item('E3').id)}`)
  })

  it("ends no later than the giver's own access", async () => {
    await wide(`update public.document_access set expires_at = '2098-06-30T23:59:59.999Z' where engagement_id = ${lit(item('B1E1').id)} and profile_id = ${lit(personId('nora'))}`)
    const before = (await access('nora', 'B1E1')).people as Json[]
    const kept = before.map((p) => ({ personId: p.personId, teamId: p.teamId, canEdit: p.canEdit, expiresAt: p.expiresAt }))
    expect((await save('nora', 'B1E1', false, [...kept, { personId: personId('lee') }])).status).toBe(200)
    const [row] = await sql(`select expires_at::text as until from public.document_access where engagement_id = ${lit(item('B1E1').id)} and profile_id = ${lit(personId('lee'))}`)
    expect(String(row.until)).toContain('2098-06-30')
  })
})

describe('a list someone else has changed', () => {
  it('is not written over', async () => {
    const read = await access('tara', 'E3')
    expect((await save('tara', 'E3', false, [{ personId: personId('ben') }], read.stamp)).status).toBe(200)
    expect((await save('tara', 'E3', false, [], read.stamp)).status).toBe(409)
    expect((await save('tara', 'E3', false, [], (await access('tara', 'E3')).stamp)).status).toBe(200)
  })
})

describe('what sits above', () => {
  it('is not named to someone who does not see it', async () => {
    // Ben is on the deal room, inside an engagement he doesn't see.
    expect((await access('ben', 'E2F1')).hiddenBy).toEqual({ kind: 'engagement', name: '' })
    expect((await access('max', 'E2F1')).hiddenBy).toEqual({ kind: 'engagement', name: 'Secret' })
    expect(((await access('ben', 'E2F1')).above as Json[]).length).toBe(0)
  })
})

describe('a removed file', () => {
  const url = async (who: PersonKey, key: string, version: string) => {
    const r = await reader(who)
    return answered(await handleUrl(r, post(), new URLSearchParams({ record: item(key).record, documentId: version }), await callerLevel(r.serviceClient, r.callerId, 'Documents', 'read')))
  }
  it('is not handed to someone who cannot open the recycle bin', async () => {
    const service = await testService()
    expect(await callerLevel(service, personId('mia'), 'Documents', 'delete')).toBeTypeOf('number')
    await wide(`update public.access_role_permissions set delete_level = 0 where entity = 'Documents' and role_id in (select role_id from public.user_access_roles where user_id = ${lit(personId('max'))})`)
    expect((await url('max', 'binned', latest('binned'))).body.error).toBe('Document not found.')
    // An older version of a live one is still theirs: refused only because the made-up file has no bytes.
    expect((await url('max', 'half', latest('half'))).body.error).not.toBe('Document not found.')
  })
})

describe('leaving a restricted place', () => {
  it('is asked about, for a file and for a folder, and done once said', async () => {
    const file = { record: 'client', documentId: latest('note'), folderId: item('F1').id }
    expect(await act('tara', handleMoveDocument, file)).toMatchObject({ status: 409, body: { code: 'leaves_restriction' } })
    expect((await act('tara', handleMoveDocument, { ...file, leaveRestricted: true })).status).toBe(200)
    const folder = { folderId: item('FLi').id, parentId: null }
    expect(await act('tara', handleMoveFolder, folder)).toMatchObject({ status: 409, body: { code: 'leaves_restriction' } })
    expect((await act('tara', handleMoveFolder, { ...folder, leaveRestricted: true })).status).toBe(200)
  })

  it('is not asked about where nothing is restricted, or the file has its own restriction', async () => {
    expect((await act('tara', handleMoveDocument, { record: 'engagement', documentId: latest('plan'), folderId: item('EF1').id })).status).toBe(200)
    expect((await act('tara', handleMoveDocument, { record: 'engagement', documentId: latest('board'), folderId: item('EF1').id })).status).toBe(200)
  })
})

describe('a file waiting for approval', () => {
  it('keeps its name', async () => {
    await wide(`update public.file_versions set approval_state = 'pending' where id = ${lit(latest('owens'))}`)
    const renamed = await act('tara', handleRenameDocument, { record: 'engagement', documentId: latest('owens'), fileName: 'other.pdf' })
    expect(renamed).toMatchObject({ status: 400, body: { error: expect.stringContaining('waiting for approval') } })
  })
})

describe('groups', () => {
  const GROUP = otherId('9', 77)
  it('that need everyone count members who cannot see a restricted file', async () => {
    const service = await testService()
    await wide(`
      insert into public.approver_groups (id, organisation_id, team_id, name, requires_all)
        select ${lit(GROUP)}, id, null, 'Access review group', true from public.organisations order by created_at limit 1;
      insert into public.approver_group_members (group_id, profile_id) values (${lit(GROUP)}, ${lit(personId('abby'))}), (${lit(GROUP)}, ${lit(personId('max'))});
      insert into public.approval_rules (team_id, category_id, group_id)
        select ${lit(teamId('A'))}, f.category_id, ${lit(GROUP)} from public.files f where f.id = ${lit(item('salary').id)} and f.category_id is not null`)
    const { data } = await registerFor(service, personId('mia'), '*').eq('id', latest('salary'))
    const routing = (await loadRouting(service, data, false)).get(latest('salary'))!
    // Max uploaded this version, so only he is left out by that; Abby sees it.
    expect(routing.requiresAll).toBe(true)
    await wide(`insert into public.approver_group_members (group_id, profile_id) values (${lit(GROUP)}, ${lit(personId('ben'))})`)
    const again = (await loadRouting(service, data, false)).get(latest('salary'))!
    expect(again.pool).toContain(personId('ben'))
  }, 120_000)

  it('are not a way in for someone who only keeps them', async () => {
    const service = await testService()
    await wide(`insert into public.access_role_permissions (role_id, entity, read_level, write_level, delete_level)
      select role_id, 'Groups', 2, 2, 0 from public.user_access_roles where user_id = ${lit(personId('nora'))}
      on conflict (role_id, entity) do update set write_level = 2`)
    const ctx: TeamContext = {
      request: post(), serviceClient: service, callerId: personId('nora'), globalAdmin: false, history: async () => {},
      payload: { groupId: GROUP, name: 'Access review group', requiresAll: true, memberIds: [personId('abby'), personId('nora')] },
    }
    expect(await answered(await saveApproverGroup(ctx))).toMatchObject({ status: 403, body: { error: expect.stringContaining('yourself') } })
    const without = { ...ctx, payload: { ...ctx.payload, memberIds: [personId('abby')] } }
    expect((await answered(await saveApproverGroup(without))).status).toBe(200)
    await wide(`delete from public.approver_groups where id = ${lit(GROUP)}`)
  })
})

describe('in the database', () => {
  it('a check-out is a change to the file, on its folder', async () => {
    const [mark] = await sql('select coalesce(max(id), 0) as id from public.sync_log')
    await wide(`insert into public.document_checkouts (family_id, record, "by", by_name) values (${lit(item('msa').id)}, 'client', ${lit(personId('tara'))}, 'Tara')`)
    await wide(`delete from public.document_checkouts where family_id = ${lit(item('msa').id)}`)
    const lines = await sql(`select kind, action, parent_id from public.sync_log where id > ${mark.id} and item_id = ${lit(item('msa').id)}`)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toEqual({ kind: 'file', action: 'changed', parent_id: item('F3').id })
  })

  it("a deleted client's boards are archived and nobody is left on their list", async () => {
    const [client, board] = [otherId('a', 501), otherId('b', 501)]
    await wide(`
      insert into public.clients (id, organisation_id, team_id, name, created_by) select ${lit(client)}, id, ${lit(teamId('C'))}, 'Going', ${lit(personId('gail'))} from public.organisations order by created_at limit 1;
      insert into public.boards (id, team_id, name, client_id) values (${lit(board)}, ${lit(teamId('C'))}, 'Going board', ${lit(client)});
      insert into public.board_access (board_id, principal_kind, principal_id) values (${lit(board)}, 'person', ${lit(personId('nora'))})`)
    await wide(`delete from public.clients where id = ${lit(client)}`)
    const [row] = await sql(`select archived_at is not null as archived, client_id, (select count(*)::int from public.board_access a where a.board_id = b.id) as listed from public.boards b where id = ${lit(board)}`)
    expect(row).toEqual({ archived: true, client_id: null, listed: 0 })
    await wide(`delete from public.boards where id = ${lit(board)}`)
  })

  it('disabling someone ends their sessions and assistants, and so does their end date', async () => {
    const who = lit(personId('max'))
    const open = `insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), ${who}, now(), now());
      insert into public.assistant_approvals (user_id, client_id, authorization_id) values (${who}, gen_random_uuid(), gen_random_uuid()::text);`
    const left = `select (select count(*)::int from auth.sessions where user_id = ${who}) as sessions,
      (select count(*)::int from public.assistant_approvals where user_id = ${who} and revoked_at is null) as assistants`
    await wide(`${open} select public.end_person_access(${who})`)
    expect((await sql(left))[0]).toEqual({ sessions: 0, assistants: 0 })
    await wide(`${open} update public.profiles set expires_at = current_date - 5 where id = ${who}; select public.disable_expired_users()`)
    expect((await sql(left))[0]).toEqual({ sessions: 0, assistants: 0 })
    expect((await sql(`select status from public.profiles where id = ${who}`))[0].status).toBe('disabled')
  })

  it('an assistant connected over 14 days ago is taken off, with a line in the audit log', async () => {
    const app = otherId('c', 501)
    await wide(`insert into public.assistant_approvals (user_id, client_id, authorization_id, approved_at) values (${lit(personId('mia'))}, ${lit(app)}, gen_random_uuid()::text, now() - interval '15 days')`)
    expect((await sql('select public.end_expired_assistants() as ended'))[0].ended).toBeGreaterThanOrEqual(1)
    const [row] = await sql(`select (select count(*)::int from public.assistant_approvals where client_id = ${lit(app)} and revoked_at is null) as live,
      (select count(*)::int from public.audit_log where target_id = ${lit(app)} and action = 'assistant_disconnected') as lines`)
    expect(row.live).toBe(0)
    expect(Number(row.lines)).toBeGreaterThanOrEqual(1)
  })

  it('nobody signed out has any right on a table, and nobody signed in may write one', async () => {
    const [row] = await sql(`
      select count(*) filter (where has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate'))::int as anon,
             count(*) filter (where has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate'))::int as authenticated
        from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`)
    expect(row).toEqual({ anon: 0, authenticated: 0 })
  })
})
