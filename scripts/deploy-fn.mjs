#!/usr/bin/env node
// Deploy a Supabase edge function via the Management API.
//
//   node scripts/deploy-fn.mjs <function-slug> [--no-verify-jwt] [--verify-only]
//
// --verify-only skips the deploy and just byte-checks the live function against
// the local source.
//
// Needs SUPABASE_ACCESS_TOKEN (a personal access token, org-wide, so treat it
// like a password).
//
// Steps:
//   1. Collect index.ts plus every _shared file its imports reach.
//   2. Stage LF copies (the bundler wants LF) as source/index.ts + _shared/*.
//   3. Multipart POST through curl, not fetch: the proxy intercepts TLS and
//      node's fetch fails; curl uses the OS certificate store. The token goes in
//      a header file (-H @file), never on curl's command line, where any program
//      or process audit log on the PC could read it.
//   4. Download the deployed source and diff every file. This has caught real
//      drift, so never skip it.
//
// verify_jwt defaults to true; every function checks the caller itself too, so
// a wrong flag fails safe.

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { functionFiles } from './fn-files.mjs'

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF
const API = `https://api.supabase.com/v1/projects/${PROJECT_REF}/functions`

const slug = process.argv[2]
const verifyJwt = !process.argv.includes('--no-verify-jwt')
const verifyOnly = process.argv.includes('--verify-only')
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!slug) fail('Usage: node scripts/deploy-fn.mjs <function-slug> [--no-verify-jwt] [--verify-only]')
if (!PROJECT_REF) fail('SUPABASE_PROJECT_REF is not set.')
if (!token) fail('SUPABASE_ACCESS_TOKEN is not set.')

// The directory's functions sit in directory/supabase/functions; FUNCTIONS_ROOT names it.
const root = process.env.FUNCTIONS_ROOT ?? join('supabase', 'functions')

// 1. Collect index.ts, its siblings, the _shared closure and any borrowed modules (fn-files.mjs).
let files
try {
  files = functionFiles(slug, root)
} catch (error) {
  fail(error.message)
}

// 2. Stage LF copies in the API's layout
const stage = mkdtempSync(join(tmpdir(), `deploy-${slug}-`))
for (const f of files) {
  mkdirSync(join(stage, dirname(f.rel)), { recursive: true })
  writeFileSync(join(stage, f.rel), f.text)
}

// curl with the token read from a header file, which is deleted straight after.
function curl(args, options = {}) {
  const head = join(stage, '__headers')
  writeFileSync(head, `Authorization: Bearer ${token}`, { mode: 0o600 })
  try {
    return execFileSync('curl', [...args, '-H', `@${head}`], options)
  } finally {
    unlinkSync(head)
  }
}

// 3. Deploy (curl multipart)
if (!verifyOnly) {
  const metadata = JSON.stringify({ name: slug, entrypoint_path: 'source/index.ts', verify_jwt: verifyJwt })
  const args = [
    '-sS', '-X', 'POST', `${API}/deploy?slug=${slug}`,
    '-F', `metadata=${metadata}`,
  ]
  for (const f of files) args.push('-F', `file=@${join(stage, f.rel)};filename=${f.rel}`)
  const res = JSON.parse(curl(args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
  if (!res.version) fail(`Deploy failed: ${JSON.stringify(res)}`)
  console.log(`Deployed ${slug} v${res.version} (verify_jwt: ${res.verify_jwt})`)
}

// 4. Byte-verify against what the platform now serves.
// The ESZIP's module bodies are transpiled, but each source map embeds the
// original file in sourcesContent. JSON-encode the local file the same way and
// require those bytes in the archive.
const bodyPath = join(stage, '__deployed.eszip')
curl(['-sS', `${API}/${slug}/body`, '-o', bodyPath])
const archive = readFileSync(bodyPath)
let drift = 0
for (const f of files) {
  const jsonEscaped = Buffer.from(JSON.stringify(f.text).slice(1, -1), 'utf8')
  if (!archive.includes(jsonEscaped)) {
    // A module with only types is dropped by the bundler, so its absence is only
    // drift if it has runtime code.
    const runtime = f.text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/^\s*import type[\s\S]*?;\s*$/gm, '')
      .replace(/^\s*export (?:type|interface)[\s\S]*?^}\s*$/gm, '')
      .replace(/^\s*export type .*$/gm, '')
      .trim()
    if (runtime === '') continue
    console.error(`DRIFT: ${f.rel} — its exact source is not in the deployed bundle's source maps`)
    drift++
  }
}
const extras = [...archive.toString('latin1').matchAll(/source\/(source|_shared)\/[\w./-]+\.ts/g)]
  .map((m) => m[0].replace(/^source\//, ''))
  .filter((p, i, a) => a.indexOf(p) === i && !files.some((f) => f.rel === p))
for (const p of extras) { console.error(`UNEXPECTED file in deployed bundle: ${p}`); drift++ }
rmSync(stage, { recursive: true, force: true })
if (drift) fail(`${drift} problem(s) — do not trust this deploy; investigate before proceeding.`)
console.log(`Byte-verified ${files.length} file(s) — deploy is exactly the local source.`)

function fail(msg) {
  console.error(msg)
  process.exit(1)
}
