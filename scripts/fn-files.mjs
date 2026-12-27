// The files one edge function is deployed with, in the Management API's layout:
// source/index.ts with its sibling modules, the _shared modules they reach, and
// any other function's modules they run (mcp runs the Documents, Clients,
// Engagements and Boards handlers), as <function>/<name>.ts.
//
// deploy-fn.mjs deploys them; server-release.mjs bundles them for the directory.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const lf = (s) => s.replace(/\r\n/g, '\n')

export function functionFiles(slug, root = join('supabase', 'functions')) {
  const fnDir = join(root, slug)
  const sharedDir = join(root, '_shared')
  const entry = lf(readFileSync(join(fnDir, 'index.ts'), 'utf8'))

  const siblings = new Map()
  const siblingQueue = [...entry.matchAll(/from ['"]\.\/([\w-]+)\.ts['"]/g)].map((m) => m[1])
  while (siblingQueue.length) {
    const name = siblingQueue.pop()
    if (siblings.has(name)) continue
    const text = lf(readFileSync(join(fnDir, `${name}.ts`), 'utf8'))
    siblings.set(name, text)
    for (const m of text.matchAll(/from ['"]\.\/([\w-]+)\.ts['"]/g)) siblingQueue.push(m[1])
  }

  // Their own ./ and ../ imports still resolve beside source/ and _shared/.
  const borrowed = new Map()
  const borrowedIn = (text) => [...text.matchAll(/from ['"]\.\.\/([\w-]+)\/([\w-]+)\.ts['"]/g)]
    .filter((m) => m[1] !== '_shared')
    .map((m) => `${m[1]}/${m[2]}`)
  const borrowQueue = [entry, ...siblings.values()].flatMap(borrowedIn)
  while (borrowQueue.length) {
    const rel = borrowQueue.pop()
    if (borrowed.has(rel)) continue
    const fn = rel.split('/')[0]
    const text = lf(readFileSync(join(root, `${rel}.ts`), 'utf8'))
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

  const files = [{ rel: 'source/index.ts', text: entry }]
  for (const [name, text] of siblings) files.push({ rel: `source/${name}.ts`, text })
  for (const [rel, text] of borrowed) files.push({ rel: `${rel}.ts`, text })
  for (const name of shared) files.push({ rel: `_shared/${name}.ts`, text: lf(readFileSync(join(sharedDir, `${name}.ts`), 'utf8')) })

  // Unpinned supabase-js floats to esm.sh's latest, which has shipped broken before.
  for (const f of files)
    if (/esm\.sh\/@supabase\/supabase-js@2(?![\d.])/.test(f.text))
      throw new Error(`${f.rel} imports supabase-js unpinned (@2). Pin it (e.g. @2.111.0) before deploying.`)
  return files
}

// The functions that have no signed-in caller, or check it themselves, deploy without the gateway's JWT check.
export const NO_VERIFY_JWT = ['bin_sweep', 'job_worker', 'alert_sender', 'oauth_consent', 'mcp']
