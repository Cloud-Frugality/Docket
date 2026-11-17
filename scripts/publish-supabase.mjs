#!/usr/bin/env node
// Copy the committed supabase/ folder to the repository Supabase is linked to.
//
//   node scripts/publish-supabase.mjs
//
// This repository is the source of truth. The linked repository holds only
// supabase/ at its root (working directory "."), so a push there applies any
// new migration to the linked project. Publishes HEAD, so commit first.
// Edge functions are not declared in config.toml, so they still deploy only
// through scripts/deploy-fn.mjs.

import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const REMOTE = process.env.SUPABASE_REPO_URL ?? 'https://github.com/Cloud-Frugality/Docket-Supabase.git'
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

if (git(['status', '--porcelain', '--', 'supabase'])) fail('supabase/ has uncommitted changes. Commit them first.')
const source = git(['rev-parse', '--short', 'HEAD'])
const files = git(['ls-files', 'supabase']).split('\n').filter(Boolean)

const work = mkdtempSync(join(tmpdir(), 'publish-supabase-'))
try {
  // An empty remote has nothing to clone, so start it here.
  const empty = git(['ls-remote', REMOTE]) === ''
  if (empty) {
    git(['init', '-b', 'main'], work)
    git(['remote', 'add', 'origin', REMOTE], work)
  } else {
    git(['clone', '--depth', '1', REMOTE, '.'], work)
  }
  for (const key of ['user.name', 'user.email']) git(['config', key, git(['config', key])], work)

  // Replace the folder whole, so a file deleted here is deleted there.
  rmSync(join(work, 'supabase'), { recursive: true, force: true })
  for (const file of files) {
    mkdirSync(dirname(join(work, file)), { recursive: true })
    cpSync(file, join(work, file))
  }
  writeFileSync(
    join(work, 'README.md'),
    '# Supabase folder\n\nA copy of `supabase/` from the application repository, published by `scripts/publish-supabase.mjs`. Do not edit here; change the application repository and publish again.\n',
  )

  git(['add', '-A'], work)
  if (!git(['status', '--porcelain'], work)) {
    console.log('Nothing to publish: the linked repository already matches.')
  } else {
    git(['commit', '-m', `Publish supabase/ from ${source}`], work)
    git(['push', 'origin', 'HEAD:main'], work)
    console.log(`Published supabase/ from ${source} to ${REMOTE}`)
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
