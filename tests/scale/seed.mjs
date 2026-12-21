#!/usr/bin/env node
// Fills the test project with enough data to see how the document lists hold up.
//
//   DOCKET_TEST_REF=<test ref> node --use-system-ca tests/scale/seed.mjs 50000    file rows to reach
//   DOCKET_TEST_REF=<test ref> node --use-system-ca tests/scale/seed.mjs wipe
//
// The first run makes 20 teams, 201 people, 2,000 clients, 10,000 engagements
// and 60,000 folders; every run then adds files up to the number asked for.
// Rows are made inside Postgres (generate_series), not sent one by one.
//
// While the places load, the row triggers on their tables are switched off in
// the same transaction and back on before it commits (the sync log and the
// invalidate broadcast each run a query a row), and their markers are worked
// out once at the end. Files load with their own triggers on, so their place,
// lock, latest version and the counters are kept as in use; only the sync log
// is switched off for them.

import { databaseMb, ours, sid, sql } from './db.mjs'

const TEAMS = 20
const PEOPLE = 200 // and one more, the global admin, in no team
const CLIENTS = 2000
const ENGAGEMENTS = 10000
const FOLDERS_EACH = 5
// 15% of files have 2 to 4 versions, so a file is 1.3 rows on average.
const ROWS_PER_FILE = 1.3
const CHUNK = 20000
// The free plan stops at 500 MB.
const MAX_MB = Number(process.env.SCALE_MAX_MB ?? 350)

const TABLES = ['clients', 'engagements', 'document_folders', 'document_access']
const quiet = (statements) => `
  ${TABLES.map((t) => `alter table public.${t} disable trigger user;`).join('\n  ')}
  alter table public.files disable trigger log_sync;
  alter table public.files disable trigger log_sync_update;
  ${statements}
  alter table public.files enable trigger log_sync;
  alter table public.files enable trigger log_sync_update;
  ${TABLES.map((t) => `alter table public.${t} enable trigger user;`).join('\n  ')}`

const ORG = '(select id from public.organisations order by created_at limit 1)'
const teamOfClient = (c) => `((((${c}) - 1) % ${TEAMS}) + 1)`

async function wipe() {
  await sql(quiet(`
    delete from public.document_access where ${ours('id')};
    delete from public.files where ${ours('id')};
    delete from public.file_counts where ${ours('id')};
    delete from public.document_folders where ${ours('id')};
    delete from public.engagements where ${ours('id')};
    delete from public.clients where ${ours('id')};
    delete from public.teams where ${ours('id')};
    delete from public.access_roles where ${ours('id')};
    delete from auth.users where ${ours('id')};
    delete from public.sync_log where ${ours('team_id')} or ${ours('item_id')};`))
  // Give the space back, or the next load starts from a bloated database.
  for (const t of [...TABLES, 'files', 'file_versions', 'file_counts', 'sync_log']) await sql(`vacuum full public.${t}`)
  console.log(`Wiped. The database is ${await databaseMb()} MB.`)
}

// Teams, people, clients, engagements, folders, and the people added and shares on them.
async function seedPlaces() {
  const folders = (owner, count, offset) => `
    insert into public.document_folders (id, ${owner}_id, parent_id, name, restricted)
      select ${sid('folder', `${offset} + (o - 1) * ${FOLDERS_EACH} + s`)}, ${sid(owner, 'o')},
             -- Two at the top, and a chain four deep under the first.
             case s when 3 then ${sid('folder', `${offset} + (o - 1) * ${FOLDERS_EACH} + 1`)}
                    when 4 then ${sid('folder', `${offset} + (o - 1) * ${FOLDERS_EACH} + 3`)}
                    when 5 then ${sid('folder', `${offset} + (o - 1) * ${FOLDERS_EACH} + 4`)} end,
             'Folder ' || s, (${offset} + (o - 1) * ${FOLDERS_EACH} + s) % 100 = 13
        from generate_series(1, ${count}) o, generate_series(1, ${FOLDERS_EACH}) s;`

  await sql(quiet(`
    -- No password, so nobody can sign in as one of them. Their profiles come from the trigger.
    insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
      select ${sid('person', 'p')}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'person' || p || '@scale.test',
             jsonb_build_object('first_name', 'Scale', 'last_name', 'Person ' || p), now(), now()
        from generate_series(1, ${PEOPLE + 1}) p;

    insert into public.access_roles (id, name) values (${sid('role', 1)}, 'Scale test: Member'), (${sid('role', 2)}, 'Scale test: Own only');
    insert into public.access_role_permissions (role_id, entity, read_level, write_level, delete_level) values
      (${sid('role', 1)}, 'Documents', 2, 2, 0), (${sid('role', 1)}, 'Clients', 2, 0, 0), (${sid('role', 1)}, 'Engagements', 2, 0, 0),
      (${sid('role', 2)}, 'Documents', 1, 1, 0), (${sid('role', 2)}, 'Clients', 2, 0, 0), (${sid('role', 2)}, 'Engagements', 2, 0, 0);
    -- The last person of each team is at Documents Own; the one past the end is the global admin.
    insert into public.user_access_roles (user_id, role_id)
      select ${sid('person', 'p')},
             case when p > ${PEOPLE} then (select id from public.access_roles where is_system and name = 'Administrator')
                  when p > ${PEOPLE - TEAMS} then ${sid('role', 2)} else ${sid('role', 1)} end
        from generate_series(1, ${PEOPLE + 1}) p;

    insert into public.teams (id, organisation_id, name)
      select ${sid('team', 't')}, ${ORG}, 'Scale team ' || t from generate_series(1, ${TEAMS}) t;
    -- Ten people a team; the first of each is its admin.
    insert into public.team_members (team_id, user_id, role)
      select ${sid('team', teamOfClient('p'))}, ${sid('person', 'p')}, case when p <= ${TEAMS} then 'team_admin' else 'member' end
        from generate_series(1, ${PEOPLE}) p;
    -- Sixty of them are in the next team as well.
    insert into public.team_members (team_id, user_id, role)
      select ${sid('team', `(${teamOfClient('p')} % ${TEAMS}) + 1`)}, ${sid('person', 'p')}, 'member'
        from generate_series(${TEAMS + 1}, ${TEAMS * 4}) p;

    insert into public.clients (id, name, country_code, industry, created_by, organisation_id, team_id, restricted)
      select ${sid('client', 'c')}, 'Scale client ' || c, 'ZA', 'Finance', ${sid('person', teamOfClient('c'))}, ${ORG},
             ${sid('team', teamOfClient('c'))}, c % 50 = 0
        from generate_series(1, ${CLIENTS}) c;
    -- Five engagements a client. The team is set here because the trigger that copies it is off.
    insert into public.engagements (id, client_id, name, country_code, start_date, end_date, created_by, organisation_id, team_id, engagement_type_id, restricted)
      select ${sid('engagement', 'e')}, ${sid('client', `((e - 1) % ${CLIENTS}) + 1`)}, 'Scale engagement ' || e, 'ZA', '2026-01-01', '2026-12-31',
             ${sid('person', teamOfClient(`((e - 1) % ${CLIENTS}) + 1`))}, ${ORG}, ${sid('team', teamOfClient(`((e - 1) % ${CLIENTS}) + 1`))},
             (select id from public.engagement_types order by sort_order, id limit 1), e % 50 = 7
        from generate_series(1, ${ENGAGEMENTS}) e;
    ${folders('engagement', ENGAGEMENTS, 0)}
    ${folders('client', CLIENTS, ENGAGEMENTS * FOLDERS_EACH)}

    -- People added: to the locked clients, to one engagement in 25 and to the locked folders.
    insert into public.document_access (id, client_id, profile_id, can_edit)
      select ${sid('access', 'c')}, ${sid('client', 'c')}, ${sid('person', `(c * 7) % ${PEOPLE} + 1`)}, c % 100 = 0
        from generate_series(1, ${CLIENTS}) c where c % 50 = 0;
    insert into public.document_access (id, engagement_id, profile_id, can_edit)
      select ${sid('access', '100000 + e')}, ${sid('engagement', 'e')}, ${sid('person', `(e * 7) % ${PEOPLE} + 1`)}, e % 50 = 0
        from generate_series(1, ${ENGAGEMENTS}) e where e % 25 = 0;
    insert into public.document_access (id, folder_id, profile_id, can_edit)
      select ${sid('access', '200000 + f')}, ${sid('folder', 'f')}, ${sid('person', `(f * 7) % ${PEOPLE} + 1`)}, f % 200 = 13
        from generate_series(1, ${(ENGAGEMENTS + CLIENTS) * FOLDERS_EACH}) f where f % 100 = 13;

    -- Can view rows, some with an end: clients to teams, engagements and folders to people. One in three has run out, one in three ends in 2099.
    insert into public.document_access (id, client_id, team_id, can_edit, expires_at)
      select ${sid('share', 'c')}, ${sid('client', 'c')}, ${sid('team', `(c + 5) % ${TEAMS} + 1`)}, false, null
        from generate_series(1, ${CLIENTS}) c where c % 100 = 1;
    insert into public.document_access (id, engagement_id, profile_id, can_edit, expires_at)
      select ${sid('share', '100000 + e')}, ${sid('engagement', 'e')}, ${sid('person', `(e * 11) % ${PEOPLE} + 1`)}, false,
             case e % 3 when 0 then timestamptz '2020-01-01' when 1 then timestamptz '2099-01-01' end
        from generate_series(1, ${ENGAGEMENTS}) e where e % 40 = 3;
    insert into public.document_access (id, folder_id, profile_id, can_edit, expires_at)
      select ${sid('share', '200000 + f')}, ${sid('folder', 'f')}, ${sid('person', `(f * 11) % ${PEOPLE} + 1`)}, false,
             case f % 3 when 0 then timestamptz '2020-01-01' when 1 then timestamptz '2099-01-01' end
        from generate_series(1, ${(ENGAGEMENTS + CLIENTS) * FOLDERS_EACH}) f where f % 300 = 1;
  `))
  // The triggers that keep the markers were off: work them out once for every place.
  await sql(`select private.refresh_marks(array(select id from public.clients where ${ours('id')}))`)
  // That wrote every folder a second time; give the space back.
  await sql('vacuum full public.document_folders')
}

// Files number `from` to `to`. Two hashes of the number decide everything about
// a file, so a rerun makes the same file.
async function seedFiles(from, to) {
  const insert = (record) => `
    -- With its latest version's copy written now, so filing the versions finds nothing to change on it.
    insert into public.files (id, client_id, engagement_id, folder_id, file_name, uploaded_by, created_at, restricted,
                              latest_version_id, version, version_count, content_type, size_bytes, category_id, reference,
                              version_uploaded_by, version_created_at, archived_at)
      select ${sid('family', 'f.n')},
             ${record === 'client' ? sid('client', 'f.record_n') : sid('client', `((f.record_n - 1) % ${CLIENTS}) + 1`)},
             ${record === 'client' ? 'null::uuid' : sid('engagement', 'f.record_n')},
             case when f.slot > 0 then ${sid('folder', 'f.folder_n')} end,
             -- A name of its own, since a place holds one live file of a name.
             'file-' || lpad(f.n::text, 7, '0') || '.pdf', ${sid('person', 'f.uploader')},
             timestamptz '2026-01-01' + f.n * interval '1 minute' + interval '1 second', f.locked,
             case when not f.binned then ${sid('version', 'f.n * 8 + f.versions')} end, f.versions, case when f.binned then 0 else f.versions end,
             'application/pdf', 20000 + f.h % 5000000, c.id,
             case when f.h % 5 = 0 then 'REF-' || f.n end, ${sid('person', 'f.uploader')},
             timestamptz '2026-01-01' + f.n * interval '1 minute' + f.versions * interval '1 second',
             case when f.binned then timestamptz '2026-11-01' end
        from fam f join cat c on c.n = f.h % 4
       where f.on_client = ${record === 'client'};
    insert into public.file_versions (id, file_id, version, file_name, content_type, size_bytes, storage_path,
                                      category_id, reference, uploaded_by, created_at, archived_at, archived_by)
      select ${sid('version', 'f.n * 8 + v')}, ${sid('family', 'f.n')}, v,
             'file-' || lpad(f.n::text, 7, '0') || '.pdf', 'application/pdf', 20000 + f.h % 5000000, 'scale/' || f.n || '/' || v,
             c.id, case when f.h % 5 = 0 then 'REF-' || f.n end,
             ${sid('person', 'f.uploader')}, timestamptz '2026-01-01' + f.n * interval '1 minute' + v * interval '1 second',
             case when f.binned then timestamptz '2026-11-01' end, case when f.binned then ${sid('person', 'f.uploader')} end
        from fam f join cat c on c.n = f.h % 4, generate_series(1, f.versions) v
       where f.on_client = ${record === 'client'};`

  await sql(quiet(`
    create temp table fam on commit drop as
      with hashed as (
        select n, hashint4(n) & 2147483647 as h, hashint4(-n) & 2147483647 as g from generate_series(${from}, ${to}) n
      ),
      placed as (
        select n, h, g, g % ${TEAMS} + 1 as team,
               -- One file in 50 lands in its team's one busy folder.
               (h / 7) % 50 = 0 as busy,
               h % 100 < 15 as wants_client,
               (g / 20) % ${CLIENTS / TEAMS} as j, (g / 2000) % ${ENGAGEMENTS / CLIENTS} as i,
               -- 0 and 1 sit directly on the record, 2 to 6 in one of its five folders.
               (g / 10007) % 7 as place
          from hashed
      )
      select n, h,
             wants_client and not busy as on_client,
             case when busy then team
                  when wants_client then team + ${TEAMS} * j
                  else team + ${TEAMS} * j + ${CLIENTS} * i end as record_n,
             case when busy then 1 else greatest(place - 1, 0) end as slot,
             team + ${TEAMS} * ((g / 97) % ${PEOPLE / TEAMS}) as uploader,
             case when (h / 100) % 100 < 5 then 2 when (h / 100) % 100 < 10 then 3 when (h / 100) % 100 < 15 then 4 else 1 end as versions,
             (h / 10000) % 100 < 3 as binned,
             (h / 1000000) % 100 = 0 as locked,
             0 as folder_n
        from placed;
    update fam set folder_n = case when on_client then ${ENGAGEMENTS * FOLDERS_EACH} else 0 end + (record_n - 1) * ${FOLDERS_EACH} + slot where slot > 0;
    -- A file keeps its category by id: the four the files are spread over, made here if the project lacks one.
    insert into public.document_categories (organisation_id, name)
      select (select o.id from public.organisations o order by o.created_at limit 1), k.name
        from unnest(array['Contract', 'Report', 'Letter', 'Other']) k (name)
       where not exists (select 1 from public.document_categories c where c.name = k.name);
    create temp table cat on commit drop as
      select c.id, (k.n - 1)::int as n
        from unnest(array['Contract', 'Report', 'Letter', 'Other']) with ordinality k (name, n)
        join public.document_categories c on c.name = k.name;
    ${insert('engagement')}
    ${insert('client')}
    -- A few files have someone from anywhere added, and a few are shared.
    insert into public.document_access (id, family_id, profile_id, can_edit)
      select ${sid('access', '1000000 + n')}, ${sid('family', 'n')}, ${sid('person', `h % ${PEOPLE} + 1`)}, n % 1000 = 0 from fam where n % 500 = 0;
    insert into public.document_access (id, family_id, profile_id, can_edit, expires_at)
      select ${sid('share', '1000000 + n')}, ${sid('family', 'n')}, ${sid('person', `h % ${PEOPLE} + 1`)}, false,
             case n % 3 when 0 then timestamptz '2020-01-01' when 1 then timestamptz '2099-01-01' end
        from fam where n % 700 = 0 and not locked;
  `))
}

const count = async (what) => Number((await sql(`select count(*) as n from ${what}`))[0].n)
const files = async () => count(`public.files where ${ours('id')}`)

const arg = process.argv[2]
if (arg === 'wipe') {
  await wipe()
} else if (/^\d+$/.test(arg ?? '')) {
  const wanted = Math.round(Number(arg) / ROWS_PER_FILE)
  if ((await count(`public.teams where ${ours('id')}`)) === 0) {
    await seedPlaces()
    console.log('Made the teams, people, clients, engagements and folders.')
  }
  let have = await files()
  while (have < wanted) {
    const mb = await databaseMb()
    if (mb > MAX_MB) {
      console.log(`Stopping early: the database is ${mb} MB, over the ${MAX_MB} MB this may fill.`)
      break
    }
    const to = Math.min(have + CHUNK, wanted)
    await seedFiles(have + 1, to)
    have = to
    console.log(`${have} files.`)
  }
  // Fresh statistics, or the planner guesses from an empty table.
  await sql('analyze')
  const rows = await count(`public.file_versions where ${ours('id')}`)
  console.log(`${have} files in ${rows} rows. The database is ${await databaseMb()} MB.`)
} else {
  console.error('Say how many file rows to reach (50000, 250000, 500000), or wipe.')
  process.exit(2)
}
