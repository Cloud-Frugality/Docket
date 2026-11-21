#!/usr/bin/env node
// Seed a fresh project with sample data.
//
//   SUPABASE_PROJECT_REF=<ref> node --use-system-ca scripts/seed.mjs
//
// Needs SUPABASE_ACCESS_TOKEN. --use-system-ca because the proxy intercepts TLS
// and node's fetch only trusts it through the Windows certificate store.
//
// Creates the sample people as confirmed logins (no email sent, random
// password) with a read-only "Member" role, runs seed.sql (which refuses a
// database that already has clients), then uploads the sample files.

import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const OLD_PROJECT_REF = 'ocesnkhpmoczwrodgwqe'
const REF = process.env.SUPABASE_PROJECT_REF
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!REF) fail('SUPABASE_PROJECT_REF is not set.')
if (REF === OLD_PROJECT_REF) fail('Refusing to seed the old Vantage project.')
if (!token) fail('SUPABASE_ACCESS_TOKEN is not set.')

const mgmt = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

const PEOPLE = [
  ['Thandi', 'Mokoena', 'thandi.mokoena@example.com'],
  ['Liam', "O'Connor", 'liam.oconnor@example.com'],
  ['Priya', 'Naidoo', 'priya.naidoo@example.com'],
  ['Sipho', 'Dlamini', 'sipho.dlamini@example.com'],
  ['Emma', 'van der Merwe', 'emma.vandermerwe@example.com'],
  ['Ahmed', 'Patel', 'ahmed.patel@example.com'],
]

// Read everything a member works with; change nothing.
const MEMBER_READS = ['Clients', 'Engagements', 'Users', 'Documents', 'Bug Reports', 'Feature Requests']

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: mgmt,
    body: JSON.stringify({ query }),
  })
  const text = await res.text()
  if (!res.ok) fail(`SQL failed: HTTP ${res.status} ${text}`)
  return JSON.parse(text)
}

const keysRes = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`, { headers: mgmt })
if (!keysRes.ok) fail(`api-keys: HTTP ${keysRes.status}`)
const keys = await keysRes.json()
const secret = (keys.find((k) => k.type === 'secret') ?? keys.find((k) => k.name === 'service_role'))?.api_key
if (!secret) fail('No service key found.')

// The sample files need storage, so find out now rather than half way through.
const storageCheck = await fetch(`https://${REF}.supabase.co/storage/v1/bucket`, {
  headers: { apikey: secret, Authorization: `Bearer ${secret}` },
})
if (!storageCheck.ok) fail(`storage: HTTP ${storageCheck.status} ${await storageCheck.text()}`)

const [{ id: memberRole }] = await sql(`
  insert into public.access_roles (name) values ('Member')
  on conflict (name) do update set name = excluded.name
  returning id;`)
await sql(`select public.replace_role_permissions('${memberRole}', '${JSON.stringify(
  MEMBER_READS.map((entity) => ({ entity, read_level: 2, write_level: 0, delete_level: 0 })),
)}'::jsonb);`)
console.log('Member role ready')

for (const [first, last, email] of PEOPLE) {
  const res = await fetch(`https://${REF}.supabase.co/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password: randomBytes(24).toString('base64url'),
      email_confirm: true,
      user_metadata: { first_name: first, last_name: last },
    }),
  })
  const body = await res.json()
  if (!res.ok && body.error_code !== 'email_exists') fail(`create ${email}: HTTP ${res.status} ${JSON.stringify(body)}`)
  console.log(res.ok ? `created ${email}` : `exists ${email}`)
}
await sql(`
  insert into public.user_access_roles (user_id, role_id)
  select p.id, '${memberRole}' from public.profiles p
  where p.email in (${PEOPLE.map(([, , email]) => `'${email}'`).join(', ')})
  on conflict do nothing;`)

await sql(readFileSync('supabase/seed.sql', 'utf8'))
console.log('seed.sql applied')

// ---------------------------------------------------------------- sample files
// Each is a real one-page PDF in storage, so opening one works. `by` is who
// uploaded it (null for the administrator); `state` is where its approval
// stands; `age` is how many days ago it arrived.
const ENGAGEMENT = 'engagement'
const CLIENT = 'client'
const onboardingSow = randomUUID()
const FILES = [
  // Meridian Bank
  { rec: CLIENT, on: 'Meridian Bank', file: 'Meridian Master Services Agreement.pdf', type: 'Master Services Agreement', status: 'Signed', ref: 'MSA-0420', from: '2026-01-01', to: '2028-12-31', by: 'thandi.mokoena', state: 'approved', age: 300 },
  { rec: CLIENT, on: 'Meridian Bank', file: 'Meridian Mutual NDA.pdf', type: 'Non-Disclosure Agreement', status: 'Signed', ref: 'NDA-0113', from: '2025-11-01', to: '2026-12-31', by: 'thandi.mokoena', state: 'approved', age: 370, note: 'Renew before the fraud pilot starts.' },
  { rec: ENGAGEMENT, on: 'Digital Onboarding Platform', file: 'Onboarding SOW v1.pdf', type: 'Statement of Work', status: 'Draft', ref: 'SOW-1001', from: '2026-03-01', to: '2027-02-28', by: 'liam.oconnor', state: 'none', age: 280, family: onboardingSow, version: 1 },
  { rec: ENGAGEMENT, on: 'Digital Onboarding Platform', file: 'Onboarding SOW v2 signed.pdf', type: 'Statement of Work', status: 'Signed', ref: 'SOW-1001', from: '2026-03-01', to: '2027-02-28', by: 'liam.oconnor', state: 'approved', age: 265, family: onboardingSow, version: 2 },
  { rec: ENGAGEMENT, on: 'Digital Onboarding Platform', file: 'Onboarding Purchase Order.pdf', type: 'Purchase Order', status: 'Final', ref: 'PO-778123', from: '2026-03-01', to: '2027-02-28', by: 'liam.oconnor', state: 'pending', age: 3 },
  { rec: ENGAGEMENT, on: 'Digital Onboarding Platform', file: 'Onboarding Solution Design.pdf', type: 'Solution Design', status: 'Final', by: 'emma.vandermerwe', state: 'approved', age: 240 },
  { rec: ENGAGEMENT, on: 'Digital Onboarding Platform', file: 'October Status Report.pdf', type: 'Status Report', status: 'Final', by: 'emma.vandermerwe', state: 'none', age: 20 },
  { rec: ENGAGEMENT, on: 'Core Banking Support', file: 'Core Banking Service Levels.pdf', type: 'Service Level Agreement', status: 'Signed', ref: 'SLA-0420-A', from: '2026-01-01', to: '2028-12-31', by: 'thandi.mokoena', state: 'approved', age: 310, hold: true },
  { rec: ENGAGEMENT, on: 'Core Banking Support', file: 'Core Banking Change Request 14.pdf', type: 'Change Request', status: 'Final', by: 'liam.oconnor', state: 'pending', age: 2 },
  { rec: ENGAGEMENT, on: 'Fraud Analytics Pilot', file: 'Fraud Analytics Proposal.pdf', type: 'Proposal', status: 'Draft', by: null, state: 'none', age: 6 },
  // Harbourline Logistics
  { rec: ENGAGEMENT, on: 'Fleet Tracking Rebuild', file: 'Fleet Tracking Contract.pdf', type: 'Contract', status: 'Signed', ref: 'SOW-1002', from: '2026-06-01', to: '2027-05-31', by: 'sipho.dlamini', state: 'approved', age: 180 },
  { rec: ENGAGEMENT, on: 'Fleet Tracking Rebuild', file: 'Fleet Tracking Pricing Model.pdf', type: 'Pricing Model', status: 'Final', by: 'sipho.dlamini', state: 'sent_back', age: 9, comment: 'The travel line is missing. Add it and send it again.' },
  { rec: ENGAGEMENT, on: 'Warehouse Systems Support', file: 'Warehouse Support Renewal.pdf', type: 'Renewal', status: 'Final', ref: 'REN-0055', from: '2027-02-01', to: '2028-01-31', by: 'sipho.dlamini', state: 'pending', age: 1 },
  // Northwind Health
  { rec: CLIENT, on: 'Northwind Health', file: 'Northwind NDA.pdf', type: 'Non-Disclosure Agreement', status: 'Signed', ref: 'NDA-0127', from: '2026-08-01', to: '2028-07-31', by: null, state: 'approved', age: 110 },
  { rec: ENGAGEMENT, on: 'Patient Portal Discovery', file: 'Patient Portal Statement of Work.pdf', type: 'Statement of Work', status: 'Signed', ref: 'POV-0007', from: '2026-09-01', to: '2026-12-15', by: 'emma.vandermerwe', state: 'approved', age: 85 },
  { rec: ENGAGEMENT, on: 'Patient Portal Discovery', file: 'Discovery Workshop Minutes.pdf', type: 'Meeting Minutes', status: 'Final', by: 'emma.vandermerwe', state: 'none', age: 30 },
  // Atlas Insurance Group
  { rec: ENGAGEMENT, on: 'Claims Automation', file: 'Claims Automation Contract.pdf', type: 'Contract', status: 'Signed', ref: 'SOW-1003', from: '2026-04-01', to: '2026-12-31', by: 'ahmed.patel', state: 'approved', age: 235 },
  { rec: ENGAGEMENT, on: 'Claims Automation', file: 'Claims Automation Acceptance.pdf', type: 'Acceptance Sign-off', status: 'Final', by: 'ahmed.patel', state: 'pending', age: 4 },
  { rec: ENGAGEMENT, on: 'Broker Portal Refresh', file: 'Broker Portal Contract.pdf', type: 'Contract', status: 'Signed', ref: 'SOW-0961', from: '2026-01-15', to: '2026-07-15', by: 'ahmed.patel', state: 'approved', age: 320 },
  { rec: ENGAGEMENT, on: 'Broker Portal Refresh', file: 'Broker Portal Handover.pdf', type: 'Handover Document', status: 'Final', by: 'ahmed.patel', state: 'none', age: 125 },
  // Kestrel Telecom
  { rec: CLIENT, on: 'Kestrel Telecom', file: 'Kestrel Master Services Agreement.pdf', type: 'Master Services Agreement', status: 'Signed', ref: 'MSA-0421', from: '2025-11-01', to: '2027-10-31', by: 'priya.naidoo', state: 'approved', age: 385 },
  { rec: ENGAGEMENT, on: 'Network Operations Centre', file: 'NOC Purchase Order.pdf', type: 'Purchase Order', status: 'Signed', ref: 'PO-4410087', from: '2025-11-01', to: '2026-10-31', by: 'sipho.dlamini', state: 'approved', age: 380 },
  { rec: ENGAGEMENT, on: '5G Billing Proof of Concept', file: '5G Billing RFP.pdf', type: 'RFP', status: 'Final', by: 'priya.naidoo', state: 'none', age: 14 },
  // Solace Energy, Brightmart Retail (archived), Civitas Public Services
  { rec: ENGAGEMENT, on: 'Grid Monitoring Dashboard', file: 'Grid Monitoring Contract.pdf', type: 'Contract', status: 'Final', ref: 'SOW-1004', from: '2026-07-01', to: '2027-03-31', by: 'priya.naidoo', state: 'pending', age: 5 },
  { rec: ENGAGEMENT, on: 'Loyalty App', file: 'Loyalty App Contract.pdf', type: 'Contract', status: 'Signed', ref: 'SOW-0900', from: '2025-03-01', to: '2025-11-30', by: 'thandi.mokoena', state: 'approved', age: 630 },
  { rec: CLIENT, on: 'Civitas Public Services', file: 'Civitas Company Registration.pdf', type: 'Company Registration', status: 'Final', by: null, state: 'none', age: 200 },
  { rec: ENGAGEMENT, on: 'Citizen Services Portal', file: 'Citizen Portal Statement of Work.pdf', type: 'Statement of Work', status: 'Signed', ref: 'SOW-1005', from: '2026-05-01', to: '2027-04-30', by: 'liam.oconnor', state: 'approved', age: 205 },
  { rec: ENGAGEMENT, on: 'Citizen Services Portal', file: 'Citizen Portal Project Plan.pdf', type: 'Project Plan', status: 'Draft', by: 'liam.oconnor', state: 'none', age: 8 },
]

const TABLES = {
  [ENGAGEMENT]: { table: 'engagement_documents', fk: 'engagement_id', bucket: 'engagement-documents' },
  [CLIENT]: { table: 'client_documents', fk: 'client_id', bucket: 'client-documents' },
}

const parents = await sql(`
  select 'engagement' as rec, id, name from public.engagements
  union all select 'client', id, name from public.clients;`)

for (const rec of [ENGAGEMENT, CLIENT]) {
  const { table, fk, bucket } = TABLES[rec]
  const rows = []
  for (const f of FILES.filter((x) => x.rec === rec)) {
    const parent = parents.find((x) => x.rec === rec && x.name === f.on)
    if (!parent) fail(`No ${rec} named ${f.on}.`)
    const bytes = samplePdf(f.file.replace(/\.pdf$/, ''), `${f.type} for ${f.on}. Sample file.`)
    const path = `${parent.id}/${randomUUID()}-${f.file.replace(/[^A-Za-z0-9._-]/g, '-')}`
    const res = await fetch(`https://${REF}.supabase.co/storage/v1/object/${bucket}/${path}`, {
      method: 'POST',
      headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/pdf' },
      body: bytes,
    })
    if (!res.ok) fail(`upload ${f.file}: HTTP ${res.status} ${await res.text()}`)
    rows.push({ ...f, parent_id: parent.id, path, size: bytes.length, by: f.by ? `${f.by}@example.com` : null })
  }
  // The administrator stands in where no uploader is named, and decides
  // everything they did not upload (Thandi decides theirs). An approved file
  // is kept for its category's retention years.
  await sql(`
    with admin as (
      select p.id from public.profiles p
        join public.user_access_roles ur on ur.user_id = p.id
        join public.access_roles r on r.id = ur.role_id
       where r.name = 'Administrator' order by p.created_at limit 1
    ), thandi as (select id from public.profiles where email = 'thandi.mokoena@example.com'),
    f as (
      select x.*, coalesce((select id from public.profiles where email = x."by"), (select id from admin)) as uploader,
             now() - make_interval(days => x.age) as at
        from jsonb_to_recordset($seed$${JSON.stringify(rows)}$seed$::jsonb) as x(
          parent_id uuid, file text, path text, size bigint, type text, status text, ref text, "from" date, "to" date,
          note text, "by" text, state text, age int, hold boolean, family uuid, version int, comment text)
    ), d as (
      select f.*, case when f.uploader = (select id from admin) then (select id from thandi) else (select id from admin) end as decider
        from f
    )
    insert into public.${table} (${fk}, file_name, content_type, size_bytes, storage_path, document_type, status, reference,
      effective_from, effective_to, note, family_id, version, uploaded_by, created_at, approval_state, submitted_by,
      submitted_at, decided_by, decided_at, decision_comment, on_hold, hold_by, hold_at, retain_until)
    select d.parent_id, d.file, 'application/pdf', d.size, d.path, d.type, d.status, d.ref, d."from", d."to", d.note,
           coalesce(d.family, gen_random_uuid()), coalesce(d.version, 1), d.uploader, d.at, d.state,
           case when d.state <> 'none' then d.uploader end,
           case when d.state <> 'none' then d.at + interval '1 hour' end,
           case when d.state in ('approved', 'sent_back') then d.decider end,
           case when d.state in ('approved', 'sent_back') then d.at + interval '1 day' end,
           d.comment, coalesce(d.hold, false),
           case when d.hold then (select id from admin) end, case when d.hold then now() - interval '2 days' end,
           case when d.state = 'approved' and c.retention_years is not null
                then ((d.at + interval '1 day')::date + make_interval(years => c.retention_years))::date end
      from d left join public.document_categories c on c.name = d.type;`)
  console.log(`${rows.length} ${rec} files added`)
}

/** A one-page PDF saying what it stands in for. */
function samplePdf(title, line) {
  const esc = (t) => t.replace(/[\\()]/g, '\\$&')
  const stream = `BT /F1 20 Tf 72 740 Td (${esc(title)}) Tj ET\nBT /F1 11 Tf 72 710 Td (${esc(line)}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
