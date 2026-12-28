// Calls to Supabase from the owner's PC, for server-release.mjs and directory-admin.mjs.
// Through curl, not fetch: the proxy intercepts TLS and node's fetch fails; curl uses the OS certificate store.
// Bodies go through a temporary file, so nothing secret is ever on a command line.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function fail(msg) {
  console.error(msg)
  process.exit(1)
}

/** One HTTP call, answered as JSON (or null when empty). Throws with the status and body when it fails. */
export function call(method, url, headers = {}, body) {
  const dir = mkdtempSync(join(tmpdir(), 'docket-call-'))
  try {
    const head = join(dir, 'headers')
    // Headers carry tokens and keys, so they go in a file only this user can read, never on curl's command line.
    writeFileSync(head, Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\n'), { mode: 0o600 })
    const args = ['-sS', '-X', method, url, '-H', `@${head}`, '-w', '\n%{http_code}']
    if (body !== undefined) {
      const file = join(dir, 'body')
      writeFileSync(file, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), { mode: 0o600 })
      args.push('--data-binary', `@${file}`)
    }
    const out = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    const cut = out.lastIndexOf('\n')
    const status = Number(out.slice(cut + 1))
    const text = out.slice(0, cut)
    if (status < 200 || status >= 300) throw new Error(`${method} ${url.replace(/\?.*$/, '')}: HTTP ${status} ${text.slice(0, 500)}`)
    return text.trim() ? JSON.parse(text) : null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The Management API, with the owner's personal access token. */
export function mgmt(method, path, body) {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  if (!token) fail('SUPABASE_ACCESS_TOKEN is not set.')
  return call(method, `https://api.supabase.com${path}`, { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body)
}

/** A project's publishable key and the headers its secret key goes in (the legacy service key is a token, a new secret key isn't). */
export function projectKeys(ref) {
  const keys = mgmt('GET', `/v1/projects/${ref}/api-keys?reveal=true`)
  const publishable = keys.find((k) => k.type === 'publishable')?.api_key
  const legacy = keys.find((k) => k.name === 'service_role')?.api_key
  const secret = legacy ?? keys.find((k) => k.type === 'secret')?.api_key
  if (!secret) fail(`Project ${ref} has no secret key.`)
  return { publishable, service: { apikey: secret, ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}) } }
}

/** The directory's project, named by DIRECTORY_REF. Never the old Vantage project. */
export function directoryRef() {
  const ref = process.env.DIRECTORY_REF
  if (!ref) fail('DIRECTORY_REF is not set.')
  if (ref === 'ocesnkhpmoczwrodgwqe') fail('That is the old Vantage project.')
  return ref
}

/** The directory's tables, through its REST API with the secret key. */
export function rest(ref, service, method, path, body, prefer = 'return=representation') {
  return call(method, `https://${ref}.supabase.co/rest/v1/${path}`, { ...service, 'Content-Type': 'application/json', Prefer: prefer }, body)
}
