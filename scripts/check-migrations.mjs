// node scripts/check-migrations.mjs
// Lists migrations applied live but missing from supabase/migrations, and the reverse.
// It only reports; fixing drift is up to you.
//
// A history row can be the bare name ("add_engagements_is_disabled") or the full
// file stem; a file matches either.
//
// Needs SUPABASE_ACCESS_TOKEN. Uses curl because node's fetch dies behind the
// TLS proxy. Exits 1 on drift so CI fails.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const PROJECT = process.env.SUPABASE_PROJECT_REF
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!PROJECT) {
  console.error('SUPABASE_PROJECT_REF is not set.')
  process.exit(2)
}
if (!token) {
  console.error('SUPABASE_ACCESS_TOKEN is not set.')
  process.exit(2)
}

const out = execFileSync('curl', [
  '-s', '-X', 'POST',
  `https://api.supabase.com/v1/projects/${PROJECT}/database/query`,
  '-H', `Authorization: Bearer ${token}`,
  '-H', 'Content-Type: application/json',
  '--data-binary', JSON.stringify({ query: 'select version, name from supabase_migrations.schema_migrations order by version' }),
]).toString()

let applied
try {
  applied = JSON.parse(out)
} catch {
  console.error('Unexpected reply from the Management API:', out.slice(0, 300))
  process.exit(2)
}
if (!Array.isArray(applied)) {
  console.error('Unexpected reply from the Management API:', out.slice(0, 300))
  process.exit(2)
}

const dir = join(process.cwd(), 'supabase', 'migrations')
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => f.slice(0, -4)).sort()
const bare = (stem) => stem.replace(/^\d{8}_\d{2}_/, '')

const appliedNames = new Set(applied.map((row) => String(row.name)))
const fileKeys = new Set(files.flatMap((stem) => [stem, bare(stem)]))

let notApplied = files.filter((stem) => !appliedNames.has(stem) && !appliedNames.has(bare(stem)))
let notInRepo = applied.filter((row) => !fileKeys.has(String(row.name)))

// Some were applied under a different name on the same day as their file. Pair
// a leftover file with a same-day leftover history row that shares most of its
// words; anything still unpaired is real drift.
const words = (name) => new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))
const similar = (a, b) => {
  const wa = words(a)
  const wb = words(b)
  const shared = [...wa].filter((w) => wb.has(w)).length
  return shared > 0 && shared / Math.min(wa.size, wb.size) >= 0.5
}
const paired = new Set()
notApplied = notApplied.filter((stem) => {
  const day = stem.slice(0, 8)
  const row = notInRepo.find(
    (r) => !paired.has(r) && String(r.version).startsWith(day) && similar(bare(stem), String(r.name)),
  )
  if (!row) return true
  paired.add(row)
  return false
})
notInRepo = notInRepo.filter((row) => !paired.has(row))
if (paired.size) console.log(`${paired.size} applied under a different name on the same day, paired by name.`)

console.log(`${files.length} migration files, ${applied.length} applied on ${PROJECT}.`)
if (notApplied.length) {
  console.log(`\nIn the repo but not applied (${notApplied.length}):`)
  for (const stem of notApplied) console.log(`  ${stem}.sql`)
}
if (notInRepo.length) {
  console.log(`\nApplied but not in the repo (${notInRepo.length}):`)
  for (const row of notInRepo) console.log(`  ${row.version}  ${row.name}`)
}
if (!notApplied.length && !notInRepo.length) {
  console.log('No drift: every file is applied and every applied migration has its file.')
} else {
  process.exit(1)
}
