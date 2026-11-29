#!/usr/bin/env node
// Times the queries the document list makes today, against whatever the scale
// seed has loaded, for four people: a plain member, a team admin, a global
// admin and a member at Documents Own.
//
//   DOCKET_TEST_REF=<test ref> node --use-system-ca tests/scale/measure.mjs          a table
//   DOCKET_TEST_REF=<test ref> node --use-system-ca tests/scale/measure.mjs --json   the numbers
//
// Each query is what PostgREST runs for the function's call (document_administration,
// handleList and its neighbours), rebuilt by hand: the whole result of the
// function as a CTE, then the filter, the count and the page over it. Each runs
// once to warm up and five times under explain analyze; the time is the median.

import { databaseMb, idOf, ours, sql } from './db.mjs'

const RUNS = 5
const TEAM = idOf('team', 1)
// Team 1's busy folder, on its first engagement.
const FOLDER = idOf('folder', 1)
const ENGAGEMENT = idOf('engagement', 1)

const PEOPLE = [
  { role: 'member', id: idOf('person', 101) },
  { role: 'team admin', id: idOf('person', 1) },
  { role: 'global admin', id: idOf('person', 201) },
  { role: 'Own only', id: idOf('person', 181), own: true },
]

const LIST_COLUMNS =
  'id, record, record_id, record_name, client_id, client_name, work_type, team_id, record_archived_at, file_name, content_type, size_bytes, uploaded_by, created_at, document_type, status, reference, effective_from, effective_to, note, family_id, version, version_count, is_latest, updated_at, updated_by, archived_at, archived_by, approval_state, submitted_by, submitted_at, decided_by, decided_for, decided_at, decision_comment, on_hold, retain_until, folder_id, custom, restricted'

const uuids = (ids) => `array[${ids.map((id) => `'${id}'`).join(', ')}]::uuid[]`

// What loadReach gathers for the Own filter: what the person is added to or
// shared, with every folder inside a folder they reach.
async function ownFilter(person) {
  const [row] = await sql(`
    with recursive reached as (
      select a.client_id, a.engagement_id, a.folder_id, a.family_id from public.document_access a where a.profile_id = '${person}'
      union all
      select s.client_id, s.engagement_id, s.folder_id, s.family_id from public.document_shares s
       where (s.profile_id = '${person}' or s.team_id in (select team_id from public.team_members where user_id = '${person}'))
         and (s.expires_at is null or s.expires_at > now())
    ),
    within as (
      select folder_id as id from reached where folder_id is not null
      union
      select f.id from public.document_folders f join within w on f.parent_id = w.id
    )
    select coalesce((select json_agg(client_id) from reached where client_id is not null), '[]'::json) as clients,
           coalesce((select json_agg(engagement_id) from reached where engagement_id is not null), '[]'::json) as engagements,
           coalesce((select json_agg(id) from within), '[]'::json) as folders,
           coalesce((select json_agg(family_id) from reached where family_id is not null), '[]'::json) as families`)
  return `and (uploaded_by = '${person}' or client_id = any(${uuids(row.clients)}) or record_id = any(${uuids(row.engagements)})` +
    ` or folder_id = any(${uuids(row.folders)}) or family_id = any(${uuids(row.families)}))`
}

// A page with its exact count, as PostgREST asks for it.
const page = (fn, columns, where, order, limit, offset = 0) => `
  with pgrst_source as (select * from public.${fn}),
       matching as (select ${columns} from pgrst_source where ${where}),
       page as (select * from matching order by ${order} limit ${limit} offset ${offset})
  select (select count(*) from matching) as total, (select coalesce(json_agg(page), '[]'::json) from page) as body`

function queries(person, own) {
  const register = `register_for('${person}')`
  const listed = `is_latest = true ${own} and team_id = '${TEAM}'`
  const newest = 'created_at desc, id'
  const term = '%-00012%'
  return {
    'list: newest 40 of the team': page(register, LIST_COLUMNS, listed, newest, 40),
    'list: newest 40 of one folder': page(register, LIST_COLUMNS, `${listed} and folder_id = '${FOLDER}'`, newest, 40),
    'list: page at offset 2,000': page(register, LIST_COLUMNS, listed, newest, 40, 2000),
    'list: search': page(register, LIST_COLUMNS,
      `${listed} and (file_name ilike '${term}' or reference ilike '${term}' or record_name ilike '${term}' or client_name ilike '${term}' or note ilike '${term}')`, newest, 40),
    // The facets read every file the caller sees, 1,000 at a time, with no count. This is its first page.
    'facets: first 1,000 rows': `
      with pgrst_source as (select * from public.${register})
      select coalesce(json_agg(t), '[]'::json) as body from (
        select id, record, record_id, client_id, client_name, document_type, work_type, uploaded_by
          from pgrst_source where ${listed} order by id limit 1000) t`,
    'places_for: one folder': `
      with pgrst_source as (select * from public.places_for('${person}'))
      select coalesce(json_agg(t), '[]'::json) as body from (
        select kind, id, team_id, record_id, seen, can_edit, locked from pgrst_source where kind = 'folder' and id = '${FOLDER}') t`,
    'clients_for: 40 of the team by name': page(`clients_for('${person}')`, 'id, name, team_id, restricted, archived_at',
      `team_id = '${TEAM}' and archived_at is null`, 'name, id', 40),
    'engagements_for: 40 of the team by name': page(`engagements_for('${person}')`, 'id, name, client_id, team_id, status, restricted, archived_at',
      `team_id = '${TEAM}' and archived_at is null`, 'name, id', 40),
    'folders_for: one engagement': `
      with pgrst_source as (select * from public.folders_for('${person}'))
      select coalesce(json_agg(t), '[]'::json) as body from (
        select id, parent_id, name, restricted from pgrst_source where engagement_id = '${ENGAGEMENT}' order by name) t`,
  }
}

const median = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)]

async function explain(query) {
  const started = performance.now()
  const [row] = await sql(`explain (analyze, buffers, format json) ${query}`)
  const wall = performance.now() - started
  const top = row['QUERY PLAN'][0]
  return { wall, server: top['Execution Time'] + top['Planning Time'], plan: top.Plan }
}

/** One line on where a plan spends its work: scans of whole tables, sorts, and rows read and thrown away. */
function mainCost(plan) {
  const parts = []
  const walk = (node) => {
    const rows = Math.round((node['Actual Rows'] ?? 0) * (node['Actual Loops'] ?? 1))
    const dropped = Math.round((node['Rows Removed by Filter'] ?? 0) * (node['Actual Loops'] ?? 1))
    const thrown = dropped > 0 ? `, ${dropped.toLocaleString('en')} removed by filter` : ''
    if (node['Node Type'] === 'Seq Scan' && rows + dropped >= 1000) {
      parts.push(`seq scan ${node['Relation Name']} (${rows.toLocaleString('en')} rows${thrown})`)
    } else if (node['Node Type'] === 'Function Scan') {
      parts.push(`${node['Function Name']}() ${Math.round(node['Actual Total Time'])} ms (${rows.toLocaleString('en')} rows${thrown})`)
    } else if (node['Node Type'] === 'Sort' || node['Node Type'] === 'Incremental Sort') {
      if (rows >= 1000) parts.push(`sort ${rows.toLocaleString('en')} rows (${node['Sort Method']}, ${node['Sort Space Used']} kB ${String(node['Sort Space Type']).toLowerCase()})`)
    } else if (node['Node Type'] === 'WindowAgg') {
      parts.push(`window over ${rows.toLocaleString('en')} rows`)
    } else if (node['Node Type'] === 'CTE Scan' && dropped >= 1000) {
      parts.push(`${node['CTE Name']}: ${rows.toLocaleString('en')} kept${thrown}`)
    }
    for (const child of node.Plans ?? []) walk(child)
  }
  walk(plan)
  return [...new Set(parts)].join('; ') || 'index reads only'
}

// The functions are security definer, which Postgres does not inline, so the
// plan of a call shows one opaque function scan. Running the function's own
// SQL with the person written in shows what happens inside.
async function inside(fn, person) {
  const [{ prosrc }] = await sql(`select prosrc from pg_proc where proname = '${fn}' and pronamespace in ('public'::regnamespace, 'private'::regnamespace)`)
  const run = await explain(prosrc.replaceAll(/\bp_user\b/g, `'${person}'::uuid`))
  return { ms: Math.round(run.server), cost: mainCost(run.plan) }
}

const count = async (what) => Number((await sql(`select count(*) as n from ${what}`))[0].n)

const results = {
  fileRows: (await count(`public.engagement_documents where ${ours('id')}`)) + (await count(`public.client_documents where ${ours('id')}`)),
  databaseMb: await databaseMb(),
  // What a call costs before the database does any work: the trip through the Management API.
  roundTripMs: 0,
  timings: [],
  inside: [],
}
const trips = []
for (let i = 0; i < RUNS + 1; i++) trips.push((await explain('select 1')).wall)
results.roundTripMs = Math.round(median(trips.slice(1)))

for (const person of PEOPLE) {
  const own = person.own ? await ownFilter(person.id) : ''
  for (const [name, query] of Object.entries(queries(person.id, own))) {
    const [warm] = await sql(query)
    const runs = []
    for (let i = 0; i < RUNS; i++) runs.push(await explain(query))
    const middle = [...runs].sort((a, b) => a.server - b.server)[Math.floor(RUNS / 2)]
    results.timings.push({
      role: person.role,
      query: name,
      serverMs: Math.round(middle.server),
      wallMs: Math.round(median(runs.map((r) => r.wall))),
      matching: warm.total ?? warm.body.length,
      cost: mainCost(middle.plan),
    })
    console.error(`${person.role}: ${name}: ${Math.round(middle.server)} ms`)
  }
  for (const fn of ['register_for', 'place_reach']) results.inside.push({ role: person.role, fn, ...(await inside(fn, person.id)) })
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(results, null, 2))
} else {
  console.log(`${results.fileRows.toLocaleString('en')} file rows, database ${results.databaseMb} MB, round trip ${results.roundTripMs} ms\n`)
  console.log('| Query | ' + PEOPLE.map((p) => p.role).join(' | ') + ' |')
  console.log('|---|' + PEOPLE.map(() => '---:').join('|') + '|')
  for (const name of new Set(results.timings.map((t) => t.query))) {
    const cells = PEOPLE.map((p) => results.timings.find((t) => t.role === p.role && t.query === name)).map((t) => `${t.serverMs} ms (${t.matching})`)
    console.log(`| ${name} | ${cells.join(' | ')} |`)
  }
  console.log('\nServer time, median of 5, with the rows matched in brackets. Inside the functions:\n')
  for (const i of results.inside) console.log(`- ${i.role}, ${i.fn}: ${i.ms} ms. ${i.cost}`)
}
