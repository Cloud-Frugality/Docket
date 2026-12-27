#!/usr/bin/env node
// The owner's commands for the directory. Needs DIRECTORY_REF and SUPABASE_ACCESS_TOKEN.
//
//   node scripts/directory-admin.mjs code [note]             a setup code for a new client, shown once, good for 30 days
//   node scripts/directory-admin.mjs add-org <name> <ref> <domain> [domain ...]
//                                                           list a server that already exists (the live NTT one), its
//                                                           domains taken as proved; its upgrades stay by hand
//   node scripts/directory-admin.mjs add-domain <ref> <domain>
//   node scripts/directory-admin.mjs connect-hosting         the address that connects Docket's own Supabase organisation,
//                                                           where hosted clients' projects go (needs SUPABASE_OAUTH_CLIENT_ID)
//   node scripts/directory-admin.mjs status                  every organisation and where it stands
//   node scripts/directory-admin.mjs retry <name or ref>     try a failed setup again from the step it stopped at
//   node scripts/directory-admin.mjs suspend <name or ref> [note]   switch an organisation off: nobody signs in, the app
//                                                           stops and its server refuses every caller; nothing is deleted
//   node scripts/directory-admin.mjs resume <name or ref>    switch it on again
//   node scripts/directory-admin.mjs until <name or ref> <YYYY-MM-DD | none>   the last day it is paid for
//   node scripts/directory-admin.mjs licence-key [--replace] make the key the directory signs licences with, and set it
//                                                           as the directory's secret; prints the public half for the app

import { createHash, randomBytes } from 'node:crypto'
import { generateKeyPairSync } from 'node:crypto'
import { directoryRef, fail, mgmt, projectKeys, rest } from './supabase-calls.mjs'

const ref = directoryRef()
const { service } = projectKeys(ref)
const db = (method, path, body, prefer) => rest(ref, service, method, path, body, prefer)
const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const token = (n) => randomBytes(n).toString('base64url')
const q = encodeURIComponent

const [command, ...args] = process.argv.slice(2)
switch (command) {
  case 'code': {
    // As the directory's rules make them: twelve from letters that can't be misread, in threes of four.
    const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
    const chars = [...randomBytes(12)].map((b) => letters[b % letters.length]).join('')
    const code = `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`
    const expires = new Date(Date.now() + 30 * 86400_000).toISOString()
    db('POST', 'setup_codes', { code_hash: sha256(code), note: args.join(' '), expires_at: expires })
    console.log(`${code}\nGood once, until ${expires.slice(0, 10)}. It isn't kept anywhere, so copy it now.`)
    break
  }

  case 'add-org': {
    const [name, projectRef, ...domains] = args
    if (!name || !projectRef || !domains.length) fail('Usage: add-org <name> <ref> <domain> [domain ...]')
    if (projectRef === 'ocesnkhpmoczwrodgwqe') fail('That is the old Vantage project.')
    const keys = projectKeys(projectRef)
    const [org] = db('POST', 'organisations', {
      name, hosting: 'docket', project_ref: projectRef, server_url: `https://${projectRef}.supabase.co`,
      publishable_key: keys.publishable, state: 'ready', upgrades: 'manual', admin_email: '',
    })
    for (const d of domains) addDomain(org.id, d)
    console.log(`Listed "${name}" with ${domains.length} domain(s).`)
    break
  }

  case 'add-domain': {
    const [projectRef, domain] = args
    if (!projectRef || !domain) fail('Usage: add-domain <ref> <domain>')
    const [org] = db('GET', `organisations?project_ref=eq.${q(projectRef)}&select=id,name`)
    if (!org) fail(`No organisation has project ${projectRef}.`)
    addDomain(org.id, domain)
    console.log(`${domain} now signs in to "${org.name}".`)
    break
  }

  case 'connect-hosting': {
    const clientId = process.env.SUPABASE_OAUTH_CLIENT_ID
    if (!clientId) fail('SUPABASE_OAUTH_CLIENT_ID is not set.')
    const state = token(24)
    const verifier = token(48)
    db('POST', 'pending_connections', { state, verifier })
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const query = new URLSearchParams({
      client_id: clientId, redirect_uri: `https://${ref}.supabase.co/functions/v1/supabase_connect`, response_type: 'code',
      state, code_challenge: challenge, code_challenge_method: 'S256',
    })
    console.log(`Open this within 30 minutes and pick Docket's own organisation:\nhttps://api.supabase.com/v1/oauth/authorize?${query}`)
    break
  }

  case 'status': {
    const orgs = db('GET', 'organisations?select=name,project_ref,hosting,state,step,error,server_version,upgrades,suspended_at,suspended_note,licensed_until,domains(domain,verified_at)&order=created_at')
    for (const o of orgs) {
      const domains = o.domains.map((d) => d.domain + (d.verified_at ? '' : ' (not proved)')).join(', ')
      console.log(`${o.name}  ${o.project_ref ?? '-'}  ${o.hosting}  ${o.state}${o.step ? ` at ${o.step}` : ''}  ${o.server_version ?? ''} ${o.upgrades}`)
      if (o.suspended_at) console.log(`  Switched off since ${o.suspended_at.slice(0, 10)}${o.suspended_note ? `: ${o.suspended_note}` : ''}`)
      if (o.licensed_until) console.log(`  Paid for until ${o.licensed_until.slice(0, 10)}${isPast(o.licensed_until) ? ', so switched off' : ''}`)
      if (domains) console.log(`  ${domains}`)
      if (o.error) console.log(`  ${o.error}`)
    }
    if (!orgs.length) console.log('No organisations yet.')
    break
  }

  case 'retry': {
    const [which] = args
    if (!which) fail('Usage: retry <name or ref>')
    const found = db('GET', `organisations?or=(name.eq.${q(which)},project_ref.eq.${q(which)})&select=id,name,state`)
    if (found.length !== 1) fail(found.length ? `${found.length} organisations match; use the ref.` : 'No organisation matches.')
    db('PATCH', `organisations?id=eq.${found[0].id}`, { state: 'setting_up', attempts: 0, error: null, updated_at: new Date().toISOString() })
    console.log(`"${found[0].name}" will be tried again within a minute.`)
    break
  }

  case 'suspend':
  case 'resume': {
    const [which, ...note] = args
    if (!which) fail(`Usage: ${command} <name or ref>${command === 'suspend' ? ' [note]' : ''}`)
    const org = one(which)
    const off = command === 'suspend'
    db('PATCH', `organisations?id=eq.${org.id}`, off
      ? { suspended_at: new Date().toISOString(), suspended_note: note.join(' ') }
      : { suspended_at: null, suspended_note: '' })
    push(org, off || isPast(org.licensed_until))
    break
  }

  case 'until': {
    const [which, day] = args
    if (!which || !day || !(day === 'none' || /^\d{4}-\d{2}-\d{2}$/.test(day))) fail('Usage: until <name or ref> <YYYY-MM-DD | none>')
    const org = one(which)
    // Paid for to the end of that day, UTC.
    const until = day === 'none' ? null : new Date(`${day}T23:59:59Z`).toISOString()
    db('PATCH', `organisations?id=eq.${org.id}`, { licensed_until: until })
    console.log(until ? `"${org.name}" is paid for to the end of ${day}; it switches off by itself after that.` : `"${org.name}" has no end date.`)
    push(org, !!org.suspended_at || isPast(until))
    break
  }

  case 'licence-key': {
    // A new key means every installed Docket needs the new public half before it takes a licence again.
    if (!args.includes('--replace')) {
      const secrets = mgmt('GET', `/v1/projects/${ref}/secrets`)
      if (secrets.some((s) => s.name === 'LICENCE_KEY')) fail('The directory already has a licence key. Every installed Docket checks against it; --replace makes a new one, and then each needs an update.')
    }
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    // The private half goes straight to the directory and is never shown or written anywhere else.
    mgmt('POST', `/v1/projects/${ref}/secrets`, [{ name: 'LICENCE_KEY', value: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64') }])
    console.log(`Set as the directory's LICENCE_KEY. The public half, for Licences.PublicKey in the app:\n${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`)
    break
  }

  default:
    fail('Commands: code, add-org, add-domain, connect-hosting, status, retry, suspend, resume, until, licence-key. See the top of this file.')
}

function one(which) {
  const found = db('GET', `organisations?or=(name.eq.${q(which)},project_ref.eq.${q(which)})&select=id,name,project_ref,connection_id,suspended_at,licensed_until`)
  if (found.length !== 1) fail(found.length ? `${found.length} organisations match; use the ref.` : 'No organisation matches.')
  return found[0]
}

function isPast(when) {
  return !!when && new Date(when) < new Date()
}

// Tells the organisation's own server now, where this PC's access token reaches it (Docket's own projects, the
// live NTT one). Otherwise the provisioner tells it within a minute, through the organisation's connection.
function push(org, off) {
  const sql = `update public.organisations set suspended_at = ${off ? 'coalesce(suspended_at, now())' : 'null'};`
  try {
    mgmt('POST', `/v1/projects/${org.project_ref}/database/query`, { query: sql })
    db('PATCH', `organisations?id=eq.${org.id}`, { suspension_pushed: off })
    console.log(`"${org.name}" is switched ${off ? 'off' : 'on'}, its server too.`)
  } catch (error) {
    if (org.connection_id) console.log(`"${org.name}" is switched ${off ? 'off' : 'on'}. Its server is told within a minute.`)
    else console.log(`"${org.name}" is switched ${off ? 'off' : 'on'} in the directory, but its server couldn't be told: ${error.message}`)
  }
}

// The owner vouches for these, so they are proved straight away and taken from anyone else claiming them.
function addDomain(organisationId, input) {
  const domain = input.trim().toLowerCase()
  const now = new Date().toISOString()
  db('DELETE', `domains?domain=eq.${q(domain)}&organisation_id=neq.${organisationId}`, undefined, 'return=minimal')
  db('POST', 'domains?on_conflict=domain,organisation_id', { domain, organisation_id: organisationId, token: token(18), verified_at: now, checked_at: now },
    'resolution=merge-duplicates,return=minimal')
}
