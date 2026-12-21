// Wipes and rebuilds the access tests' world in the test project. Everything
// it makes has an id in one range, and the wipe deletes only that range, so
// other test data in the project is left alone.

import { lit, sql } from './db.ts'
import { ID_FROM, ID_TO, ITEMS, PERSON_KEYS, ROLES, TEAMS, item, person, personId, roleId, teamId, type Item, type PersonKey, type TeamKey } from './world.ts'

const ours = (column: string) => `${column} between '${ID_FROM}' and '${ID_TO}'`
const ORG = '(select id from public.organisations order by created_at limit 1)'
const text = (value: string) => `'${value.replaceAll("'", "''")}'`

// What each role grants: read, write, delete (0 none, 1 Own, 2 All). The
// Administrator role is the project's own and is only looked up.
const GRANTS: Record<string, Record<string, [number, number, number]>> = {
  Member: { Documents: [2, 2, 0], Clients: [2, 0, 0], Engagements: [2, 0, 0] },
  'Own only': { Documents: [1, 1, 0], Clients: [2, 0, 0], Engagements: [2, 0, 0] },
}

function resetSql(): string {
  return `
    -- Nothing here may be held or retained when it goes, or the guards refuse.
    update public.clients set on_hold = false where ${ours('id')} and on_hold;
    update public.engagements set on_hold = false where ${ours('id')} and on_hold;
    update public.file_versions set on_hold = false, retain_until = null where ${ours('id')};
    -- A client takes its engagements, folders and files with it, and a file the people added to it and its shares.
    delete from public.clients where ${ours('id')};
    -- A team with boards is not deleted from under them, so the boards go first (boards.test.ts makes them),
    -- and their cards, comments and lists with them.
    delete from public.boards where ${ours('id')} or ${ours('team_id')};
    delete from public.approver_groups where ${ours('id')};
    delete from public.teams where ${ours('id')};
    delete from public.access_roles where ${ours('id')};
    delete from auth.users where ${ours('id')};
    delete from public.sync_log where ${ours('team_id')} or ${ours('item_id')};
  `
}

function peopleSql(): string {
  const users = PERSON_KEYS.map((key) => {
    const [first, last] = person(key).name.split(' ')
    const meta = JSON.stringify({ first_name: first, last_name: last })
    // No password, so nobody can sign in as one of them. Auth can't read a login whose token columns are null:
    // listing users then fails for everyone, so they are empty, as Auth leaves them.
    return `(${lit(personId(key))}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '${key}@access.test', '${meta}'::jsonb, now(), now(), '', '', '', '')`
  })
  const roles = ROLES.filter((name) => name !== 'Administrator')
  const grants = roles.flatMap((name) =>
    Object.entries(GRANTS[name]).map(([entity, [read, write, del]]) => `(${lit(roleId(name))}, ${text(entity)}, ${read}, ${write}, ${del})`))
  const holds = PERSON_KEYS.map((key) => {
    const role = person(key).role
    // The global admin role is the one every project starts with.
    const id = role === 'Administrator' ? `(select id from public.access_roles where is_system and name = 'Administrator')` : lit(roleId(role))
    return `(${lit(personId(key))}, ${id})`
  })
  const members = PERSON_KEYS.flatMap((key) =>
    Object.entries(person(key).teams).map(([team, role]) => `(${lit(teamId(team as TeamKey))}, ${lit(personId(key))}, ${text(role)})`))
  const disabled = PERSON_KEYS.filter((key) => person(key).disabled).map((key) => lit(personId(key)))

  return `
    -- The profile of each comes from the on_auth_user_created trigger.
    insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new) values
      ${users.join(',\n      ')};
    insert into public.access_roles (id, name) values ${roles.map((name) => `(${lit(roleId(name))}, ${text(`Access test: ${name}`)})`).join(', ')};
    insert into public.access_role_permissions (role_id, entity, read_level, write_level, delete_level) values
      ${grants.join(',\n      ')};
    insert into public.user_access_roles (user_id, role_id) values ${holds.join(', ')};
    insert into public.teams (id, organisation_id, name) values
      ${Object.entries(TEAMS).map(([key, name]) => `(${lit(teamId(key as TeamKey))}, ${ORG}, ${text(name)})`).join(', ')};
    insert into public.team_members (team_id, user_id, role) values ${members.join(', ')};
    update public.profiles set status = 'disabled' where id in (${disabled.join(', ')});
  `
}

/** The first person of a team, as whoever made its clients. */
function creator(team: TeamKey): string {
  return lit(personId(PERSON_KEYS.find((key) => team in person(key).teams) ?? 'gail'))
}

function itemSql(it: Item, n: number): string {
  const id = lit(it.id)
  const parent = it.parent ? item(it.parent) : null
  if (it.kind === 'client') {
    return `insert into public.clients (id, name, country_code, industry, created_by, organisation_id, team_id, restricted)
      values (${id}, ${text(it.name)}, 'ZA', 'Finance', ${creator(it.team)}, ${ORG}, ${lit(teamId(it.team))}, ${it.locked});`
  }
  if (it.kind === 'engagement') {
    return `insert into public.engagements (id, client_id, name, country_code, start_date, end_date, created_by, organisation_id, team_id, engagement_type_id, restricted)
      values (${id}, ${lit(parent!.id)}, ${text(it.name)}, 'ZA', '2026-01-01', '2026-12-31', ${creator(it.team)}, ${ORG},
              ${lit(teamId(it.team))}, (select id from public.engagement_types order by sort_order, id limit 1), ${it.locked});`
  }
  const owner = `${it.record}_id`
  const recordId = lit(item(it.recordKey).id)
  const folderId = parent!.kind === 'folder' ? lit(parent!.id) : 'null'
  if (it.kind === 'folder') {
    return `insert into public.document_folders (id, ${owner}, parent_id, name, restricted) values (${id}, ${recordId}, ${folderId}, ${text(it.name)}, ${it.locked});`
  }
  // A file: its row, then one row a version, no stored object behind it. It is
  // whoever uploaded its first version's; its team and client come from where it sits.
  const record = item(it.recordKey)
  const clientId = lit(record.kind === 'client' ? record.id : item(record.parent!).id)
  const rows = it.versions.map((v, i) => {
    const by = lit(personId(v.by))
    return `(${lit(v.id)}, ${id}, ${i + 1}, ${text(it.name)}, 'application/pdf', 1000, 'access-test/${it.key}/v${i + 1}', ${by}, ` +
      `timestamptz '2026-01-01' + interval '${n} hours ${i} minutes', ${v.removed ? `timestamptz '2026-06-01', ${by}` : 'null, null'}, ` +
      // Every version has a category; which one says nothing about who sees it.
      `(select id from public.document_categories where name = 'Other'))`
  })
  return `insert into public.files (id, client_id, engagement_id, folder_id, restricted, access_by_admin, uploaded_by, created_at)
      values (${id}, ${clientId}, ${it.record === 'engagement' ? recordId : 'null'}, ${folderId}, ${it.locked}, ${it.byAdmin},
              ${lit(personId(it.versions[0].by))}, timestamptz '2026-01-01' + interval '${n} hours');
    insert into public.file_versions (id, file_id, version, file_name, content_type, size_bytes, storage_path, uploaded_by, created_at, archived_at, archived_by, category_id)
      values ${rows.join(',\n             ')};`
}

function accessSql(): string {
  const column = { client: 'client_id', engagement: 'engagement_id', folder: 'folder_id', file: 'family_id' }
  const added = ITEMS.flatMap((it) =>
    Object.entries(it.added).map(([key, grant]) => `insert into public.document_access (${column[it.kind]}, profile_id, can_edit) values (${lit(it.id)}, ${lit(personId(key as PersonKey))}, ${grant === 'edit'});`))
  const teams = ITEMS.flatMap((it) =>
    Object.entries(it.addedTeams).map(([key, grant]) => `insert into public.document_access (${column[it.kind]}, team_id, can_edit, added_by) values (${lit(it.id)}, ${lit(teamId(key as TeamKey))}, ${grant === 'edit'}, ${lit(personId('gail'))});`))
  const ended = ITEMS.flatMap((it) =>
    it.ended.map((key) => `insert into public.document_access (${column[it.kind]}, profile_id, can_edit, expires_at) values (${lit(it.id)}, ${lit(personId(key))}, true, timestamptz '2020-01-01');`))
  const ends = { later: `timestamptz '2099-01-01'`, past: `timestamptz '2020-01-01'` }
  const shares = ITEMS.flatMap((it) =>
    it.shares.map((share) => {
      const team = share.to.startsWith('team ') ? lit(teamId(share.to.slice(5) as TeamKey)) : 'null'
      const to = team === 'null' ? lit(personId(share.to as PersonKey)) : 'null'
      // Gail gave every one: she is in no team, so none is a team of her own listed by herself.
      return `insert into public.document_access (${column[it.kind]}, profile_id, team_id, can_edit, expires_at, added_by) values (${lit(it.id)}, ${to}, ${team}, false, ${share.ends ? ends[share.ends] : 'null'}, ${lit(personId('gail'))});`
    }))
  return [...added, ...teams, ...ended, ...shares].join('\n    ')
}

/** The whole seed as one statement list, run in one transaction. */
export function seedSql(): string {
  return `
    -- Every project has its one organisation; a bare database gets one here.
    insert into public.organisations (name) select 'Access test' where not exists (select 1 from public.organisations);
    ${resetSql()}
    ${peopleSql()}
    ${ITEMS.map(itemSql).join('\n    ')}
    ${accessSql()}
  `
}

export async function resetAndSeed(): Promise<void> {
  await sql(seedSql())
}
