#!/usr/bin/env node
// Bundle the server as committed into a release for the directory, which builds each hosted or connected
// organisation's server from it and brings those with automatic upgrades up to it.
//
//   DIRECTORY_REF=<ref> node scripts/server-release.mjs [--dry-run] [--breaking]
//
// A release is one JSON file: every migration (its own begin; and commit; lines taken out, as the
// provisioner wraps each in one transaction with its record), every function's files as deploy-fn.mjs
// sends them with a hash of them, and the auth settings every server shares, read from the live project.
// --dry-run writes it to the temp folder and uploads nothing.
//
// An upgrade runs the new migrations before it deploys the new functions, so meanwhile each server runs the new
// database under the last release's functions. A new migration that drops, renames or tightens what they use is
// refused unless --breaking is given, once that has been checked (breakingStatements).
//
// Needs SUPABASE_ACCESS_TOKEN. The live NTT project is still deployed by hand, as before.

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { functionFiles, NO_VERIFY_JWT } from './fn-files.mjs'
import { call, directoryRef, fail, mgmt, projectKeys, rest } from './supabase-calls.mjs'
import { breakingStatements } from '../directory/supabase/functions/_shared/rules.ts'

const LIVE = 'mdnvkqqcgxbueqfekigg'
const dryRun = process.argv.includes('--dry-run')
const breaking = process.argv.includes('--breaking')

if (execFileSync('git', ['status', '--porcelain', '--', 'supabase'], { encoding: 'utf8' }).trim())
  fail('supabase/ has uncommitted changes. Commit them first: a release is what is committed.')

const lf = (s) => s.replace(/\r\n/g, '\n')

const migrationsDir = join('supabase', 'migrations')
const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort().map((file) => {
  const [version, ...rest] = file.replace(/\.sql$/, '').split('_')
  const sql = lf(readFileSync(join(migrationsDir, file), 'utf8')).replace(/^\s*(begin|commit)\s*;\s*$/gim, '')
  return { version, name: rest.join('_'), sql }
})

const functionsDir = join('supabase', 'functions')
const functions = readdirSync(functionsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
  .map(({ name: slug }) => {
    const files = functionFiles(slug)
    const verifyJwt = !NO_VERIFY_JWT.includes(slug)
    const hash = createHash('sha256').update(JSON.stringify({ files, verifyJwt })).digest('hex')
    return { slug, verifyJwt, hash, files }
  })

// The live project's auth settings, less what is each project's own: its address, SMTP login and hooks.
const SHARED = /^(mailer_|mfa_|oauth_server_|password_|security_|sessions_|rate_limit_)/
const ALSO = ['disable_signup', 'external_email_enabled', 'jwt_exp', 'smtp_max_frequency']
const live = mgmt('GET', `/v1/projects/${LIVE}/config/auth`)
const auth = Object.fromEntries(Object.entries(live).filter(([k, v]) => v !== null && (SHARED.test(k) || ALSO.includes(k))))
for (const [k, v] of Object.entries(auth))
  if (typeof v === 'string' && v.includes(LIVE)) fail(`The live auth setting ${k} names the live project; it can't be shared as it is.`)

const version = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
const release = { version, migrations, functions, auth }
const text = JSON.stringify(release)
console.log(`Release ${version}: ${migrations.length} migrations, ${functions.length} functions, ${Object.keys(auth).length} auth settings, ${(text.length / 1048576).toFixed(1)} MB.`)

if (dryRun) {
  const file = join(tmpdir(), `docket-server-release-${version}.json`)
  writeFileSync(file, text)
  console.log(`Written to ${file}; nothing uploaded.`)
  process.exit(0)
}

const ref = directoryRef()
const { service } = projectKeys(ref)

// The migrations new since the last release, checked for what would break its functions during an upgrade.
const [last] = rest(ref, service, 'GET', 'server_releases?select=version,path&order=version.desc&limit=1') ?? []
if (last) {
  const before = call('GET', `https://${ref}.supabase.co/storage/v1/object/server-releases/${last.path}`, service)
  const had = new Set((before?.migrations ?? []).map((m) => m.version))
  const risky = migrations.filter((m) => !had.has(m.version))
    .map((m) => ({ m, lines: breakingStatements(m.sql) })).filter((r) => r.lines.length > 0)
  if (risky.length && !breaking) {
    console.error('These new migrations drop, rename or tighten something. Until each server\'s upgrade deploys the new')
    console.error(`functions, the ones from ${last.version} run against them:`)
    for (const { m, lines } of risky) for (const line of lines) console.error(`  ${m.version}_${m.name}: ${line}`)
    fail('Check the last release\'s functions don\'t use what they change, then run again with --breaking.')
  }
}
const path = `${version}.json`
call('POST', `https://${ref}.supabase.co/storage/v1/object/server-releases/${path}`,
  { ...service, 'Content-Type': 'application/json', 'x-upsert': 'true' }, text)
rest(ref, service, 'POST', 'server_releases', { version, path })
console.log(`Uploaded. Organisations with automatic upgrades move to ${version} within a few minutes.`)
