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
//      node's fetch fails; curl uses the OS certificate store.
//   4. Download the deployed source and diff every file. This has caught real
//      drift, so never skip it.
//
// verify_jwt defaults to true; every function checks the caller itself too, so
// a wrong flag fails safe.

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF
const API = `https://api.supabase.com/v1/projects/${PROJECT_REF}/functions`

const slug = process.argv[2]
const verifyJwt = !process.argv.includes('--no-verify-jwt')
const verifyOnly = process.argv.includes('--verify-only')
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!slug) fail('Usage: node scripts/deploy-fn.mjs <function-slug> [--no-verify-jwt] [--verify-only]')
if (!PROJECT_REF) fail('SUPABASE_PROJECT_REF is not set.')
if (!token) fail('SUPABASE_ACCESS_TOKEN is not set.')

const fnDir = join('supabase', 'functions', slug)
const sharedDir = join('supabase', 'functions', '_shared')

// 1. Resolve the _shared closure from the import graph
const lf = (s) => s.replace(/\r\n/g, '\n')
const entry = lf(readFileSync(join(fnDir, 'index.ts'), 'utf8'))
// A function may be split into sibling modules beside index.ts. They ship as
// source/<name>.ts and their _shared imports join the closure.
const siblings = new Map()
const siblingQueue = [...entry.matchAll(/from ['"]\.\/([\w-]+)\.ts['"]/g)].map((m) => m[1])
while (siblingQueue.length) {
  const name = siblingQueue.pop()
  if (siblings.has(name)) continue
  const text = lf(readFileSync(join(fnDir, `${name}.ts`), 'utf8'))
  siblings.set(name, text)
  for (const m of text.matchAll(/from ['"]\.\/([\w-]+)\.ts['"]/g)) siblingQueue.push(m[1])
}
// It may also run another function's modules (mcp runs the Documents, Clients, Engagements and Boards handlers). They ship as
// <function>/<name>.ts beside source/ and _shared/, where their own ./ and ../ imports still resolve.
const borrowed = new Map()
const borrowedIn = (text) => [...text.matchAll(/from ['"]\.\.\/([\w-]+)\/([\w-]+)\.ts['"]/g)]
  .filter((m) => m[1] !== '_shared')
  .map((m) => `${m[1]}/${m[2]}`)
const borrowQueue = [entry, ...siblings.values()].flatMap(borrowedIn)
while (borrowQueue.length) {
  const rel = borrowQueue.pop()
  if (borrowed.has(rel)) continue
  const fn = rel.split('/')[0]
  const text = lf(readFileSync(join('supabase', 'functions', `${rel}.ts`), 'utf8'))
  borrowed.set(rel, text)
  for (const m of text.matchAll(/from ['"]\.\/([\w-]+)\.ts['"]/g)) borrowQueue.push(`${fn}/${m[1]}`)
  borrowQueue.push(...borrowedIn(text))
}
const shared = new Set()
const queue = [entry, ...siblings.values(), ...borrowed.values()].flatMap((text) =>
  [...text.matchAll(/from ['"]\.\.\/_shared\/([\w-]+)\.ts['"]/g)].map((m) => m[1]),
)
while (queue.length) {
  const name = queue.pop()
  if (shared.has(name)) continue
  shared.add(name)
  const src = lf(readFileSync(join(sharedDir, `${name}.ts`), 'utf8'))
  for (const m of src.matchAll(/from ['"]\.\/([\w-]+)\.ts['"]/g)) queue.push(m[1])
}

// 2. Stage LF copies in the API's layout
const stage = mkdtempSync(join(tmpdir(), `deploy-${slug}-`))
mkdirSync(join(stage, 'source'))
mkdirSync(join(stage, '_shared'))
const files = [{ rel: 'source/index.ts', text: entry }]
for (const [name, text] of siblings) files.push({ rel: `source/${name}.ts`, text })
for (const [rel, text] of borrowed) {
  mkdirSync(join(stage, rel.split('/')[0]), { recursive: true })
  files.push({ rel: `${rel}.ts`, text })
}
for (const name of shared)
  files.push({ rel: `_shared/${name}.ts`, text: lf(readFileSync(join(sharedDir, `${name}.ts`), 'utf8')) })
for (const f of files) writeFileSync(join(stage, f.rel), f.text)

// Unpinned supabase-js floats to esm.sh's latest, which has shipped broken
// before, so refuse to deploy one.
for (const f of files)
  if (/esm\.sh\/@supabase\/supabase-js@2(?![\d.])/.test(f.text))
    fail(`${f.rel} imports supabase-js unpinned (@2). Pin it (e.g. @2.111.0) before deploying.`)

// 3. Deploy (curl multipart)
if (!verifyOnly) {
  const metadata = JSON.stringify({ name: slug, entrypoint_path: 'source/index.ts', verify_jwt: verifyJwt })
  const args = [
    '-sS', '-X', 'POST', `${API}/deploy?slug=${slug}`,
    '-H', `Authorization: Bearer ${token}`,
    '-F', `metadata=${metadata}`,
  ]
  for (const f of files) args.push('-F', `file=@${join(stage, f.rel)};filename=${f.rel}`)
  const res = JSON.parse(execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
  if (!res.version) fail(`Deploy failed: ${JSON.stringify(res)}`)
  console.log(`Deployed ${slug} v${res.version} (verify_jwt: ${res.verify_jwt})`)
}

// 4. Byte-verify against what the platform now serves.
// The ESZIP's module bodies are transpiled, but each source map embeds the
// original file in sourcesContent. JSON-encode the local file the same way and
// require those bytes in the archive.
const bodyPath = join(stage, '__deployed.eszip')
execFileSync('curl', ['-sS', `${API}/${slug}/body`, '-H', `Authorization: Bearer ${token}`, '-o', bodyPath])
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
