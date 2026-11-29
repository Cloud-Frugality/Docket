#!/usr/bin/env node
// Times the queries the document functions make, against whatever the scale
// seed has loaded, for four people: a plain member, a team admin, a global
// admin and a member at Documents Own.
//
//   DOCKET_TEST_REF=<test ref> node --use-system-ca tests/scale/measure.mjs          a table
//   DOCKET_TEST_REF=<test ref> node --use-system-ca tests/scale/measure.mjs --json   the numbers
//
// Each query is the call a function makes: the list functions (list_documents
// and its neighbours) as the RPC, and the inlined ones (places_for,
// clients_for, ...) in the shape PostgREST gives them, the person coming in
// through a lateral join. Each runs once to warm up and five times under
// explain analyze; the time is the median server time. For the list's two
// first pages the page query inside list_documents is explained too, to show
// which indexes it reads.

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

const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`
const list = (person, args, extra = 'null, true, 0, 40') => `select public.list_documents('${person}', ${json(args)}, ${extra}) as body`
// How PostgREST calls a set-returning function: the arguments come in laterally.
const rest = (fn, person, query) => `
  with pgrst_source as (select x.* from (select '${person}'::uuid as p_user) b, lateral public.${fn}(p_user := b.p_user) x)
  ${query}`

function queries(person, own) {
  const team = { teamId: TEAM, own }
  return {
    'list: newest 40 of the team': list(person, team),
    'list: newest 40 of one folder': list(person, { ...team, folderId: FOLDER }),
    'list: page at offset 2,000': list(person, team, 'null, true, 2000, 40'),
    'list: next page by cursor': null,
    'list: search': list(person, { ...team, search: '-00012' }),
    'list: sort by name': list(person, team, "'file_name', true, 0, 40"),
    'facets': `select public.document_facets('${person}', ${json(team)}) as body`,
    'folder counts: one engagement': `select count(*) from public.document_folder_counts('${person}', ${json({ recordIds: [ENGAGEMENT], own })})`,
    'placeFor: one folder': rest('places_for', person, `select * from pgrst_source where kind = 'folder' and id = '${FOLDER}'`),
    'clients_for: 40 of the team by name': rest('clients_for', person,
      `select id, name from pgrst_source where team_id = '${TEAM}' and archived_at is null order by name, id limit 40`),
    'engagements_for: 40 of the team by name': rest('engagements_for', person,
      `select id, name from pgrst_source where team_id = '${TEAM}' and archived_at is null order by name, id limit 40`),
    'folders_for: one engagement': rest('folders_for', person, `select id, name from pgrst_source where engagement_id = '${ENGAGEMENT}' order by name`),
    'register_for: one family': rest('register_for', person, `select id from pgrst_source where family_id = '${idOf('family', 9)}'`),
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

/** One line on where a plan spends its work: scans of whole tables, sorts, and the indexes read. */
function mainCost(plan) {
  const parts = []
  const walk = (node) => {
    const rows = Math.round((node['Actual Rows'] ?? 0) * (node['Actual Loops'] ?? 1))
    const dropped = Math.round((node['Rows Removed by Filter'] ?? 0) * (node['Actual Loops'] ?? 1))
    const thrown = dropped > 0 ? `, ${dropped.toLocaleString('en')} removed by filter` : ''
    if (node['Node Type'] === 'Seq Scan' && rows + dropped >= 1000) {
      parts.push(`seq scan ${node['Relation Name']} (${rows.toLocaleString('en')} rows${thrown})`)
    } else if (node['Node Type'] === 'Sort' && rows >= 1000) {
      parts.push(`sort ${rows.toLocaleString('en')} rows (${node['Sort Method']})`)
    } else if (/Index/.test(node['Node Type']) && node['Index Name']) {
      parts.push(`${node['Node Type'].toLowerCase()} ${node['Index Name']} (${rows.toLocaleString('en')} rows${thrown})`)
    }
    for (const child of node.Plans ?? []) walk(child)
  }
  walk(plan)
  return [...new Set(parts)].join('; ') || 'no table read'
}

// The page query list_documents runs, prepared with the person's context, so
// its plan shows. It is the same text the function builds.
async function pagePlan(person, args) {
  const [{ clause }] = await sql(`select private.document_where(${json(args)}) as clause`)
  const query = `select array(select f.latest_version_id from public.files f where ${clause} order by f.version_created_at desc, f.latest_version_id limit 41)`
  const [row] = await sql(`
    prepare page (private.access_context, jsonb) as ${query};
    explain (analyze, format json) execute page(private.access_context('${person}'), ${json(args)});`)
  const top = row['QUERY PLAN'][0]
  return { ms: Math.round(top['Execution Time'] + top['Planning Time']), cost: mainCost(top.Plan) }
}

const count = async (what) => Number((await sql(`select count(*) as n from ${what}`))[0].n)

const results = {
  fileRows: await count(`public.file_versions where ${ours('id')}`),
  files: await count(`public.files where ${ours('id')}`),
  databaseMb: await databaseMb(),
  roundTripMs: 0,
  timings: [],
  plans: [],
}
const trips = []
for (let i = 0; i < RUNS + 1; i++) trips.push((await explain('select 1')).wall)
results.roundTripMs = Math.round(median(trips.slice(1)))

for (const person of PEOPLE) {
  const own = person.own === true
  const all = queries(person.id, own)
  // The cursor the first page hands back, for the second.
  const [first] = await sql(all['list: newest 40 of the team'])
  const cursor = first.body.nextCursor
  all['list: next page by cursor'] = cursor ? list(person.id, { teamId: TEAM, own }, `null, true, 0, 40, '${cursor}'`) : null
  for (const [name, query] of Object.entries(all)) {
    if (!query) continue
    const [warm] = await sql(query)
    const runs = []
    for (let i = 0; i < RUNS; i++) runs.push(await explain(query))
    const middle = [...runs].sort((a, b) => a.server - b.server)[Math.floor(RUNS / 2)]
    const body = warm?.body
    results.timings.push({
      role: person.role,
      query: name,
      serverMs: Math.round(middle.server),
      wallMs: Math.round(median(runs.map((r) => r.wall))),
      matching: body && typeof body === 'object' && 'total' in body ? `${body.total}${body.totalCapped ? '+' : ''}` : '',
      cost: mainCost(middle.plan),
    })
    console.error(`${person.role}: ${name}: ${Math.round(middle.server)} ms`)
  }
  results.plans.push({ role: person.role, page: 'team', ...(await pagePlan(person.id, { teamId: TEAM, own })) })
  results.plans.push({ role: person.role, page: 'folder', ...(await pagePlan(person.id, { teamId: TEAM, own, folderId: FOLDER })) })
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(results, null, 2))
} else {
  console.log(`${results.files.toLocaleString('en')} files in ${results.fileRows.toLocaleString('en')} file rows, database ${results.databaseMb} MB, round trip ${results.roundTripMs} ms\n`)
  console.log('| Query | ' + PEOPLE.map((p) => p.role).join(' | ') + ' |')
  console.log('|---|' + PEOPLE.map(() => '---:').join('|') + '|')
  for (const name of new Set(results.timings.map((t) => t.query))) {
    const cells = PEOPLE.map((p) => results.timings.find((t) => t.role === p.role && t.query === name))
      .map((t) => (t ? `${t.serverMs} ms${t.matching ? ` (${t.matching})` : ''}` : ''))
    console.log(`| ${name} | ${cells.join(' | ')} |`)
  }
  console.log("\nServer time, median of 5; a list's total in brackets (+ where it stopped counting). The page query inside list_documents:\n")
  for (const p of results.plans) console.log(`- ${p.role}, ${p.page}'s first page: ${p.ms} ms. ${p.cost}`)
}
