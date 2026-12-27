#!/usr/bin/env node
// Type-check the edge functions.
// esbuild bundles a reference to a deleted variable without complaint and it
// throws on the first request. `deno check` can't run here (the proxy breaks its
// https:// fetches), so the URL imports are stubbed as `any` and we still catch
// names that don't exist.
//
// Usage: node scripts/check-fn.mjs [slug ...]   (default: every function)
// FUNCTIONS_ROOT=directory/supabase/functions checks the directory's instead.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const fnRoot = resolve(root, process.env.FUNCTIONS_ROOT ?? join('supabase', 'functions'))
const out = join(root, 'node_modules', '.fn-check')

const slugs = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(fnRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
      .map((e) => e.name)

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

writeFileSync(
  join(out, 'globals.d.ts'),
  [
    '// Every https:// import becomes `any`. Shorthand ambient module, so named',
    '// imports from it are allowed without listing them.',
    'declare module "https://*";',
    'declare module "npm:*";',
    'declare module "jsr:*";',
    'declare const Deno: any;',
    '',
  ].join('\n'),
)

writeFileSync(
  join(out, 'tsconfig.json'),
  JSON.stringify(
    {
      compilerOptions: {
        target: 'es2022',
        lib: ['es2022', 'dom'],
        module: 'esnext',
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        strict: true,
        // The https:// stubs are any, so their callback params would all be
        // implicit-any noise.
        noImplicitAny: false,
        noEmit: true,
        skipLibCheck: true,
        types: [],
      },
      files: [
        join(out, 'globals.d.ts'),
        ...slugs.map((slug) => join(fnRoot, slug, 'index.ts')),
      ],
    },
    null,
    2,
  ),
)

// Every error fails. The baseline is clean, so a new complaint means someone
// widened a type.
let output = ''
try {
  output = execFileSync('npx', ['tsc', '-p', join(out, 'tsconfig.json')], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
} catch (error) {
  output = String(error.stdout ?? '') + String(error.stderr ?? '')
}

const errors = output.split(/\r?\n/).filter((line) => /error TS\d+:/.test(line))

if (errors.length > 0) {
  console.error('\nedge function type-check FAILED:\n')
  for (const line of errors) console.error('  ' + line)
  process.exit(1)
}
console.log(`edge functions type-check clean (${slugs.join(', ')})`)
