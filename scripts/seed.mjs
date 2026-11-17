#!/usr/bin/env node
// Seed a fresh project with sample data.
//
//   SUPABASE_PROJECT_REF=<ref> node --use-system-ca scripts/seed.mjs
//
// Needs SUPABASE_ACCESS_TOKEN. --use-system-ca because the proxy intercepts TLS
// and node's fetch only trusts it through the Windows certificate store.
//
// Creates the sample people as confirmed logins (no email sent, random
// password) with a read-only "Member" role, then runs seed.sql (which refuses a
// database that already has clients) and seed-templates.sql.

import { randomBytes } from 'node:crypto'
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
const MEMBER_READS = ['Clients', 'Engagements', 'People', 'Rate Cards', 'Documents', 'Bug Reports', 'Feature Requests', 'Templates']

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
await sql(readFileSync('supabase/seed-templates.sql', 'utf8'))
console.log('seed-templates.sql applied')

function fail(message) {
  console.error(message)
  process.exit(1)
}
