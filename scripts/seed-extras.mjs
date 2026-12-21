#!/usr/bin/env node
// Adds a fuller set of sample data to a project already seeded by seed.mjs.
//
//   SUPABASE_PROJECT_REF=<ref> node --use-system-ca scripts/seed-extras.mjs
//
// Needs SUPABASE_ACCESS_TOKEN. Run once: it refuses a project it has already
// filled. It adds folders, files of every kind the app can take (each a real
// file that passes the upload checks), versions, files in the recycle bin,
// files waiting on and through approval, restricted and shared ones, files
// whose retention has run out, and a history for every file.
//
// It allows every kind of file in the organisation's upload settings first,
// since storage refuses the kinds that are switched off.

import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { inspectFile } from '../supabase/functions/_shared/file-inspection.ts'
import { UPLOAD_FILE_TYPES, uploadKindOf, uploadMimeTypes } from '../supabase/functions/_shared/upload-rules.ts'

// `--check` only makes the sample files and puts them through the upload
// checks, touching nothing; with a folder after it, it leaves them there to open.
const checkOnly = process.argv.includes('--check')
const checkDir = process.argv[process.argv.indexOf('--check') + 1]

const OLD_PROJECT_REF = 'ocesnkhpmoczwrodgwqe'
const REF = process.env.SUPABASE_PROJECT_REF
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!checkOnly) {
  if (!REF) fail('SUPABASE_PROJECT_REF is not set.')
  if (REF === OLD_PROJECT_REF) fail('Refusing to seed the old Vantage project.')
  if (!token) fail('SUPABASE_ACCESS_TOKEN is not set.')
}

// The parts every Office file shares.
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const OFFICE_TYPE = 'application/vnd.openxmlformats-officedocument'

const contentTypes = (parts) =>
  `${XML_HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  parts.map(([name, type]) => `<Override PartName="/${name}" ContentType="${OFFICE_TYPE}.${type}+xml"/>`).join('') +
  `</Types>`

const rels = (targets) =>
  `${XML_HEAD}<Relationships xmlns="${PACKAGE}/relationships">` +
  targets.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`).join('') +
  `</Relationships>`

const mgmt = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: mgmt,
    body: JSON.stringify({ query }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`SQL failed: HTTP ${res.status} ${text}`)
  return JSON.parse(text)
}

// ---------------------------------------------------------------- the data
// People are named by the start of their email; `admin` is the first
// Administrator, who also stands in where no uploader is named.
const THANDI = 'thandi.mokoena'
const LIAM = 'liam.oconnor'
const PRIYA = 'priya.naidoo'
const SIPHO = 'sipho.dlamini'
const EMMA = 'emma.vandermerwe'
const AHMED = 'ahmed.patel'
const ADMIN = 'admin'
const E = 'engagement'
const C = 'client'

// Folders by record, each a path. `restricted` names who may see it, `shared` who it is shared with.
const FOLDERS = [
  { rec: E, on: 'Digital Onboarding Platform', paths: ['Contracts', 'Design', 'Design/Wireframes', 'Reports', 'Finance'] },
  { rec: E, on: 'Core Banking Support', paths: ['Service Reports', 'Change Requests'] },
  { rec: E, on: 'Fleet Tracking Rebuild', paths: ['Commercial', 'Delivery', 'Delivery/Diagrams'] },
  { rec: E, on: 'Patient Portal Discovery', paths: ['Workshops', 'Research'] },
  { rec: E, on: 'Claims Automation', paths: ['Contracts', 'Testing'] },
  { rec: E, on: 'Network Operations Centre', paths: ['Runbooks', 'Monthly Reports'] },
  { rec: E, on: 'Grid Monitoring Dashboard', paths: ['Design', 'Data'] },
  { rec: E, on: 'Citizen Services Portal', paths: ['Planning'] },
  { rec: C, on: 'Meridian Bank', paths: ['Legal', 'Correspondence'] },
  { rec: C, on: 'Kestrel Telecom', paths: ['Legal'] },
  { rec: C, on: 'Solace Energy', paths: ['Onboarding'] },
]
const RESTRICTED_FOLDERS = [{ on: 'Digital Onboarding Platform', path: 'Finance', people: [THANDI, LIAM] }]
const SHARED_FOLDERS = [{ on: 'Network Operations Centre', path: 'Runbooks', people: [EMMA], teams: ['HR'] }]

// `age` and `removed` are days ago. `approvals` are the approvals given so far
// where everyone in the group must approve: [who, days ago].
const DOP = 'Digital Onboarding Platform'
const CBS = 'Core Banking Support'
const FTR = 'Fleet Tracking Rebuild'
const PPD = 'Patient Portal Discovery'
const CA = 'Claims Automation'
const NOC = 'Network Operations Centre'
const GMD = 'Grid Monitoring Dashboard'
const CSP = 'Citizen Services Portal'
const tracker = randomUUID()
const findings = randomUUID()
const FILES = [
  // Meridian Bank: Digital Onboarding Platform
  { rec: E, on: DOP, dir: 'Design/Wireframes', file: 'Onboarding Wireframes - Sign Up.png', type: 'Other', status: 'Final', by: EMMA, state: 'none', age: 150 },
  { rec: E, on: DOP, dir: 'Design/Wireframes', file: 'Onboarding Wireframes - Verification.png', type: 'Other', status: 'Final', by: EMMA, state: 'none', age: 148 },
  { rec: E, on: DOP, dir: 'Design', file: 'Onboarding Architecture.drawio', type: 'Solution Design', status: 'Final', by: LIAM, state: 'approved', age: 200, decider: THANDI },
  { rec: E, on: DOP, dir: 'Design', file: 'Onboarding Design Review.pptx', type: 'Solution Design', status: 'Draft', by: EMMA, state: 'pending', age: 2 },
  { rec: E, on: DOP, dir: 'Reports', file: 'September Status Report.docx', type: 'Status Report', status: 'Final', by: EMMA, state: 'none', age: 55 },
  { rec: E, on: DOP, dir: 'Reports', file: 'November Status Report.docx', type: 'Status Report', status: 'Draft', by: EMMA, state: 'none', age: 4 },
  { rec: E, on: DOP, dir: 'Reports', file: 'Onboarding Delivery Tracker v1.xlsx', type: 'Project Plan', status: 'Draft', by: LIAM, state: 'none', age: 120, family: tracker, version: 1 },
  { rec: E, on: DOP, dir: 'Reports', file: 'Onboarding Delivery Tracker.xlsx', type: 'Project Plan', status: 'Final', by: LIAM, state: 'none', age: 60, family: tracker, version: 2 },
  { rec: E, on: DOP, dir: 'Finance', file: 'Onboarding Budget Forecast.xlsx', type: 'Pricing Model', status: 'Final', by: THANDI, state: 'approved', age: 90 },
  { rec: E, on: DOP, dir: 'Finance', file: 'Onboarding Invoice 0031.pdf', type: 'Invoice', status: 'Final', by: THANDI, state: 'approved', age: 40 },
  { rec: E, on: DOP, dir: 'Contracts', file: 'Onboarding Change Variance Order 1.pdf', type: 'Change Variance Order', status: 'Signed', ref: 'CVO-0012', from: '2026-08-01', to: '2027-02-28', by: LIAM, state: 'approved', age: 110,
    events: [['details_changed', LIAM, 105, null], ['moved', LIAM, 100, 'To Contracts']] },
  { rec: E, on: DOP, file: 'Onboarding Kick-off Notes.md', type: 'Meeting Minutes', status: 'Final', by: LIAM, state: 'none', age: 270 },
  { rec: E, on: DOP, file: 'Onboarding SOW scratch copy.docx', type: 'Other', status: 'Draft', by: LIAM, state: 'none', age: 30, removed: 12, removedBy: LIAM },
  // Meridian Bank: Core Banking Support, Fraud Analytics Pilot
  { rec: E, on: CBS, dir: 'Service Reports', file: 'Core Banking SLA Report Q2.xlsx', type: 'Status Report', status: 'Final', by: THANDI, state: 'none', age: 140 },
  { rec: E, on: CBS, dir: 'Service Reports', file: 'Core Banking SLA Report Q3.xlsx', type: 'Status Report', status: 'Final', by: THANDI, state: 'none', age: 50 },
  { rec: E, on: CBS, dir: 'Service Reports', file: 'Incident Export October.csv', type: 'Other', status: 'Final', by: LIAM, state: 'none', age: 22 },
  { rec: E, on: CBS, dir: 'Change Requests', file: 'Core Banking Change Request 12.docx', type: 'Change Request', status: 'Final', by: LIAM, state: 'approved', age: 75 },
  { rec: E, on: CBS, dir: 'Change Requests', file: 'Core Banking Change Request 13.docx', type: 'Change Request', status: 'Final', by: LIAM, state: 'sent_back', age: 20, comment: 'The rollback plan is missing. Add it and send it again.' },
  { rec: E, on: CBS, file: 'Core Banking Change Request 11 duplicate.docx', type: 'Change Request', status: 'Draft', by: LIAM, state: 'none', age: 80, removed: 35, removedBy: ADMIN },
  { rec: E, on: 'Fraud Analytics Pilot', file: 'Fraud Analytics Pitch.pptx', type: 'Proposal', status: 'Draft', by: ADMIN, state: 'none', age: 5 },
  { rec: E, on: 'Fraud Analytics Pilot', file: 'Fraud Sample Data Dictionary.json', type: 'Other', status: 'Draft', by: LIAM, state: 'none', age: 4 },
  // Harbourline Logistics
  { rec: E, on: FTR, dir: 'Commercial', file: 'Fleet Tracking Purchase Order.pdf', type: 'Purchase Order', status: 'Final', ref: 'PO-2231908', from: '2026-06-01', to: '2027-05-31', by: SIPHO, state: 'pending', age: 3,
    approvals: [[THANDI, 2]] },
  { rec: E, on: FTR, dir: 'Commercial', file: 'Fleet Tracking Pricing Model.xlsx', type: 'Pricing Model', status: 'Final', by: SIPHO, state: 'pending', age: 1 },
  { rec: E, on: FTR, dir: 'Delivery', file: 'Fleet Tracking Project Plan.xlsx', type: 'Project Plan', status: 'Final', by: SIPHO, state: 'none', age: 100 },
  { rec: E, on: FTR, dir: 'Delivery', file: 'Fleet Tracking Status Deck.pptx', type: 'Status Report', status: 'Final', by: SIPHO, state: 'none', age: 15 },
  { rec: E, on: FTR, dir: 'Delivery/Diagrams', file: 'Fleet Network Diagram.drawio', type: 'Solution Design', status: 'Final', by: SIPHO, state: 'none', age: 95 },
  { rec: E, on: FTR, dir: 'Delivery/Diagrams', file: 'Vehicle Unit Photo.png', type: 'Other', status: 'Final', by: SIPHO, state: 'none', age: 90 },
  { rec: E, on: FTR, file: 'Fleet Tracking Old Quote.pdf', type: 'Proposal', status: 'Draft', by: SIPHO, state: 'none', age: 190, removed: 3, removedBy: SIPHO },
  { rec: E, on: 'Warehouse Systems Support', file: 'Warehouse Support Handover.docx', type: 'Handover Document', status: 'Final', by: SIPHO, state: 'none', age: 45 },
  { rec: E, on: 'Warehouse Systems Support', file: 'Warehouse Device List.csv', type: 'Other', status: 'Final', by: SIPHO, state: 'none', age: 44 },
  // Northwind Health
  { rec: E, on: PPD, dir: 'Research', file: 'Patient Portal Research Findings v1.docx', type: 'Proposal Content', status: 'Draft', by: EMMA, state: 'none', age: 60, family: findings, version: 1 },
  { rec: E, on: PPD, dir: 'Research', file: 'Patient Portal Research Findings v2.docx', type: 'Proposal Content', status: 'Draft', by: EMMA, state: 'none', age: 45, family: findings, version: 2 },
  { rec: E, on: PPD, dir: 'Research', file: 'Patient Portal Research Findings.docx', type: 'Proposal Content', status: 'Final', by: EMMA, state: 'approved', age: 28, family: findings, version: 3, decider: THANDI },
  { rec: E, on: PPD, dir: 'Research', file: 'Interview Notes.odt', type: 'Meeting Minutes', status: 'Final', by: EMMA, state: 'none', age: 50 },
  { rec: E, on: PPD, dir: 'Research', file: 'Survey Results.csv', type: 'Other', status: 'Final', by: EMMA, state: 'none', age: 48 },
  { rec: E, on: PPD, dir: 'Workshops', file: 'Workshop Invitation.eml', type: 'Other', status: 'Final', by: EMMA, state: 'none', age: 75 },
  { rec: E, on: PPD, dir: 'Workshops', file: 'Workshop 1 Agenda.rtf', type: 'Meeting Minutes', status: 'Final', by: EMMA, state: 'none', age: 70 },
  { rec: E, on: PPD, dir: 'Workshops', file: 'Workshop Whiteboard.png', type: 'Other', status: 'Final', by: EMMA, state: 'none', age: 68 },
  { rec: E, on: PPD, file: 'Patient Data Handling Note.pdf', type: 'Other', status: 'Final', by: EMMA, state: 'none', age: 33, restricted: [EMMA, THANDI],
    events: [['access_changed', EMMA, 32, 'Restricted to Emma van der Merwe and Thandi Mokoena']] },
  { rec: E, on: 'Clinical Records Integration', file: 'Clinical Records RFP Response.docx', type: 'Proposal', status: 'Draft', by: THANDI, state: 'none', age: 10 },
  { rec: E, on: 'Clinical Records Integration', file: 'Clinical Integration Overview.pptx', type: 'Proposal Content', status: 'Draft', by: THANDI, state: 'none', age: 9 },
  // Atlas Insurance Group
  { rec: E, on: CA, dir: 'Contracts', file: 'Claims Automation Change Variance Order.pdf', type: 'Change Variance Order', status: 'Signed', ref: 'CVO-0020', from: '2026-09-01', to: '2026-12-31', by: AHMED, state: 'approved', age: 80, hold: true },
  { rec: E, on: CA, dir: 'Testing', file: 'Claims Test Results.xlsx', type: 'Acceptance Sign-off', status: 'Final', by: AHMED, state: 'none', age: 12 },
  { rec: E, on: CA, dir: 'Testing', file: 'Claims Test Evidence.png', type: 'Other', status: 'Final', by: AHMED, state: 'none', age: 12 },
  { rec: E, on: CA, dir: 'Testing', file: 'Claims Rules Export.xml', type: 'Other', status: 'Final', by: AHMED, state: 'none', age: 14 },
  { rec: E, on: CA, file: 'Claims Automation Draft Plan.docx', type: 'Project Plan', status: 'Draft', by: AHMED, state: 'none', age: 200, removed: 20, removedBy: AHMED },
  { rec: E, on: 'Broker Portal Refresh', file: 'Broker Portal Termination Notice.rtf', type: 'Termination Notice', status: 'Final', by: AHMED, state: 'approved', age: 130 },
  { rec: E, on: 'Broker Portal Refresh', file: 'Broker Portal Lessons Learned.md', type: 'Other', status: 'Final', by: AHMED, state: 'none', age: 124 },
  // Kestrel Telecom
  { rec: E, on: NOC, dir: 'Runbooks', file: 'NOC Escalation Runbook.md', type: 'Handover Document', status: 'Final', by: SIPHO, state: 'none', age: 300 },
  { rec: E, on: NOC, dir: 'Runbooks', file: 'NOC Alarm Codes.txt', type: 'Other', status: 'Final', by: SIPHO, state: 'none', age: 295 },
  { rec: E, on: NOC, dir: 'Runbooks', file: 'NOC Topology.drawio', type: 'Solution Design', status: 'Final', by: SIPHO, state: 'none', age: 290 },
  { rec: E, on: NOC, dir: 'Monthly Reports', file: 'NOC Report September.pdf', type: 'Status Report', status: 'Final', by: SIPHO, state: 'none', age: 52 },
  { rec: E, on: NOC, dir: 'Monthly Reports', file: 'NOC Report October.pdf', type: 'Status Report', status: 'Final', by: SIPHO, state: 'none', age: 21 },
  { rec: E, on: NOC, dir: 'Monthly Reports', file: 'NOC Ticket Export October.csv', type: 'Other', status: 'Final', by: SIPHO, state: 'none', age: 21 },
  // Approved for the Finance group by one member, the rest away.
  { rec: E, on: NOC, file: 'NOC Hardware Purchase Order.xlsx', type: 'Purchase Order', status: 'Signed', ref: 'PO-4410102', from: '2026-02-01', to: '2026-10-31', by: PRIYA, state: 'approved', age: 290, forGroup: true,
    comment: 'Ahmed is on leave until January, and the order cannot wait.' },
  // Approved by every member of the Finance group.
  { rec: E, on: NOC, file: 'NOC Renewal Purchase Order.pdf', type: 'Purchase Order', status: 'Signed', ref: 'PO-4410140', from: '2026-11-01', to: '2027-10-31', by: SIPHO, state: 'approved', age: 25, decider: AHMED,
    approvals: [[ADMIN, 24.6], [THANDI, 24.3], [AHMED, 24, 'last']] },
  { rec: E, on: '5G Billing Proof of Concept', file: 'RFP Clarification Questions.eml', type: 'RFP', status: 'Final', by: PRIYA, state: 'none', age: 12 },
  { rec: E, on: '5G Billing Proof of Concept', file: '5G Billing Proposal.pptx', type: 'Proposal', status: 'Draft', by: SIPHO, state: 'pending', age: 1 },
  // Solace Energy
  { rec: E, on: GMD, dir: 'Design', file: 'Grid Dashboard Mockup.png', type: 'Other', status: 'Final', by: PRIYA, state: 'none', age: 40 },
  { rec: E, on: GMD, dir: 'Design', file: 'Grid Dashboard Design.pptx', type: 'Solution Design', status: 'Final', by: PRIYA, state: 'none', age: 38 },
  { rec: E, on: GMD, dir: 'Data', file: 'Grid Sensor Sample.csv', type: 'Other', status: 'Final', by: SIPHO, state: 'none', age: 36 },
  { rec: E, on: GMD, dir: 'Data', file: 'Grid Feed Schema.json', type: 'Other', status: 'Final', by: SIPHO, state: 'none', age: 36 },
  { rec: E, on: GMD, file: 'Grid Monitoring Proposal.docx', type: 'Proposal', status: 'Final', by: SIPHO, state: 'approved', age: 150, decider: PRIYA, shared: [AHMED],
    events: [['access_changed', SIPHO, 20, 'Shared with Ahmed Patel']] },
  // Brightmart Retail (archived): paper whose retention has run out.
  { rec: E, on: 'Loyalty App', file: 'Loyalty App Purchase Order.pdf', type: 'Purchase Order', status: 'Signed', ref: 'PO-3300412', from: '2021-06-01', to: '2022-05-31', by: THANDI, state: 'approved', age: 2000 },
  { rec: E, on: 'Loyalty App', file: 'Loyalty App Solution Design.pdf', type: 'Solution Design', status: 'Final', by: THANDI, state: 'approved', age: 640 },
  // Civitas Public Services
  { rec: E, on: CSP, dir: 'Planning', file: 'Citizen Portal Roadmap.pptx', type: 'Project Plan', status: 'Draft', by: LIAM, state: 'none', age: 7 },
  { rec: E, on: CSP, dir: 'Planning', file: 'Citizen Portal Risk Register.xlsx', type: 'Other', status: 'Final', by: LIAM, state: 'none', age: 30 },
  { rec: E, on: CSP, file: 'Citizen Portal Draft Plan v0.pdf', type: 'Project Plan', status: 'Draft', by: LIAM, state: 'none', age: 60, removed: 1, removedBy: LIAM },
  // Clients' own files
  { rec: C, on: 'Meridian Bank', dir: 'Legal', file: 'Meridian Data Processing Agreement.pdf', type: 'Contract', status: 'Signed', ref: 'DPA-0007', from: '2026-02-01', to: '2029-01-31', by: THANDI, state: 'approved', age: 280 },
  { rec: C, on: 'Meridian Bank', dir: 'Correspondence', file: 'Meridian Renewal Email.eml', type: 'Other', status: 'Final', by: THANDI, state: 'none', age: 18 },
  { rec: C, on: 'Meridian Bank', file: 'Meridian Account Plan.pptx', type: 'Other', status: 'Final', by: THANDI, state: 'none', age: 100 },
  // Removed and then put back.
  { rec: C, on: 'Meridian Bank', file: 'Meridian Org Chart.png', type: 'Other', status: 'Final', by: THANDI, state: 'none', age: 210,
    events: [['removed', THANDI, 40, null], ['restored', ADMIN, 38, null]] },
  { rec: C, on: 'Kestrel Telecom', dir: 'Legal', file: 'Kestrel NDA.pdf', type: 'Non-Disclosure Agreement', status: 'Signed', ref: 'NDA-0140', from: '2023-06-01', to: '2025-05-31', by: PRIYA, state: 'approved', age: 1250 },
  { rec: C, on: 'Solace Energy', dir: 'Onboarding', file: 'Solace Company Registration.pdf', type: 'Company Registration', status: 'Final', by: ADMIN, state: 'none', age: 160 },
  { rec: C, on: 'Solace Energy', dir: 'Onboarding', file: 'Solace Vendor Form.docx', type: 'Other', status: 'Final', by: PRIYA, state: 'pending', age: 2 },
  { rec: C, on: 'Harbourline Logistics', file: 'Harbourline NDA.docx', type: 'Non-Disclosure Agreement', status: 'Draft', by: SIPHO, state: 'none', age: 6 },
  { rec: C, on: 'Atlas Insurance Group', file: 'Atlas Master Services Agreement.pdf', type: 'Master Services Agreement', status: 'Signed', ref: 'MSA-0433', from: '2026-01-01', to: '2028-12-31', by: AHMED, state: 'approved', age: 330 },
  { rec: C, on: 'Northwind Health', file: 'Northwind Old Contact List.csv', type: 'Other', status: 'Final', by: ADMIN, state: 'none', age: 300, removed: 50, removedBy: ADMIN },
]

// Everyone in the Finance Sign-off group must approve.
const FINANCE_GROUP_SIZE = 3

// ---------------------------------------------------------------- making it
// Every file is made and put through the app's own upload checks before anything is stored.
for (const f of FILES) {
  const kind = uploadKindOf(f.file) ?? fail(`${f.file}: not a kind the app takes.`)
  f.mime = kind.contentType
  f.bytes = sampleFile(f)
  const refusal = await inspectFile(f.bytes, f.file)
  if (refusal) fail(`${f.file} would be refused: ${refusal}`)
  if (checkOnly && checkDir) writeFileSync(join(checkDir, f.file), f.bytes)
}
if (checkOnly) {
  console.log(`${FILES.length} sample files pass the upload checks`)
  process.exit(0)
}

const [{ done }] = await sql(`select exists (select 1 from public.document_folders where name = 'Wireframes') as done;`)
if (done) fail('Refused: this project already has the extra sample data.')

const keysRes = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`, { headers: mgmt })
if (!keysRes.ok) fail(`api-keys: HTTP ${keysRes.status}`)
const keys = await keysRes.json()
const secret = (keys.find((k) => k.type === 'secret') ?? keys.find((k) => k.name === 'service_role'))?.api_key
if (!secret) fail('No service key found.')
const storage = { apikey: secret, Authorization: `Bearer ${secret}` }

const parents = await sql(`
  select 'engagement' as rec, id, name from public.engagements
  union all select 'client', id, name from public.clients;`)
const parentOf = (rec, name) => parents.find((p) => p.rec === rec && p.name === name)?.id ?? fail(`No ${rec} named ${name}.`)

const allKinds = UPLOAD_FILE_TYPES.map((t) => t.key)
await sql(`
  select public.save_upload_rules(o.id, '{${allKinds.join(',')}}'::text[], o.upload_max_mb, '{${uploadMimeTypes(allKinds).join(',')}}'::text[])
    from (select id, upload_max_mb from public.organisations order by created_at limit 1) o;`)
console.log('Every kind of file allowed')

const folderId = new Map()
const folderKey = (rec, on, path) => `${rec}|${on}|${path}`
const folderRows = []
for (const { rec, on, paths } of FOLDERS) {
  for (const path of paths) {
    const id = randomUUID()
    folderId.set(folderKey(rec, on, path), id)
    const at = path.lastIndexOf('/')
    folderRows.push({
      id,
      rec,
      parent_id: parentOf(rec, on),
      parent: at < 0 ? null : folderId.get(folderKey(rec, on, path.slice(0, at))),
      name: path.slice(at + 1),
      restricted: RESTRICTED_FOLDERS.some((r) => r.on === on && r.path === path),
    })
  }
}

const BUCKETS = { [E]: 'engagement-documents', [C]: 'client-documents' }
const stored = []
const rows = []
const approvals = []
const events = []
const access = []
const shares = []
try {
  for (const f of FILES) {
    const parent = parentOf(f.rec, f.on)
    const path = `${parent}/${randomUUID()}-${f.file.replace(/[^A-Za-z0-9._-]/g, '-')}`
    const res = await fetch(`https://${REF}.supabase.co/storage/v1/object/${BUCKETS[f.rec]}/${path}`, {
      method: 'POST',
      headers: { ...storage, 'Content-Type': f.mime },
      body: f.bytes,
    })
    if (!res.ok) throw new Error(`upload ${f.file}: HTTP ${res.status} ${await res.text()}`)
    stored.push([BUCKETS[f.rec], path])

    const id = randomUUID()
    const family = f.family ?? randomUUID()
    rows.push({
      id, rec: f.rec, parent_id: parent, file: f.file, mime: f.mime, size: f.bytes.length, path, type: f.type, status: f.status,
      ref: f.ref, from: f.from, to: f.to, by: f.by, state: f.state, age: f.age, hold: f.hold, family, version: f.version ?? 1,
      comment: f.comment, for_group: f.forGroup, removed: f.removed, removed_by: f.removedBy, restricted: !!f.restricted,
      // Nobody approves their own file.
      decider: f.decider ?? (f.by === ADMIN ? THANDI : ADMIN),
      folder: f.dir ? (folderId.get(folderKey(f.rec, f.on, f.dir)) ?? fail(`${f.file}: no folder ${f.dir}.`)) : null,
    })
    const event = (action, who, days, detail) => events.push({ rec: f.rec, doc: id, family, file: f.file, action, who, days, detail })
    for (const [action, who, days, detail] of f.events ?? []) event(action, who, days, detail)
    ;(f.approvals ?? []).forEach(([who, days, last], i) => {
      approvals.push({ rec: f.rec, doc: id, who, days })
      // The last approval settles the file, which its own history line says.
      if (!last) event('approval_recorded', who, days, `${FINANCE_GROUP_SIZE - i - 1} still to approve`)
    })
    for (const who of f.restricted ?? []) access.push({ family, who })
    for (const who of f.shared ?? []) shares.push({ family, who })
  }
  for (const r of RESTRICTED_FOLDERS) for (const who of r.people) access.push({ folder: folderId.get(folderKey(E, r.on, r.path)), who })
  for (const s of SHARED_FOLDERS) {
    const folder = folderId.get(folderKey(E, s.on, s.path))
    for (const who of s.people ?? []) shares.push({ folder, who })
    for (const team of s.teams ?? []) shares.push({ folder, team })
  }

  const json = (value) => `$seed$${JSON.stringify(value)}$seed$::jsonb`
  const documents = (rec, table, fk) => `
    insert into public.${table} (id, ${fk}, file_name, content_type, size_bytes, storage_path, document_type, status, reference,
      effective_from, effective_to, family_id, version, uploaded_by, created_at, approval_state, submitted_by, submitted_at,
      decided_by, decided_at, decision_comment, decided_for_group, on_hold, hold_by, hold_at, retain_until, folder_id, restricted,
      archived_at, archived_by)
    select x.id, x.parent_id, x.file, x.mime, x.size, x.path, x.type, x.status, x.ref, x."from", x."to", x.family, x.version,
           u.id, t.at, x.state,
           case when x.state <> 'none' then u.id end,
           case when x.state <> 'none' then t.at + interval '1 hour' end,
           case when x.state in ('approved', 'sent_back') then d.id end,
           case when x.state in ('approved', 'sent_back') then t.at + interval '1 day' end,
           x.comment, coalesce(x.for_group, false), coalesce(x.hold, false),
           case when x.hold then (select id from seed_who where key = 'admin') end, case when x.hold then now() - interval '2 days' end,
           case when x.state = 'approved' and c.retention_years is not null
                then ((t.at + interval '1 day')::date + make_interval(years => c.retention_years))::date end,
           x.folder, x.restricted, now() - x.removed * interval '1 day', r.id
      from jsonb_to_recordset(${json(rows.filter((row) => row.rec === rec))}) as x(
             id uuid, parent_id uuid, file text, mime text, size bigint, path text, type text, status text, ref text, "from" date,
             "to" date, "by" text, state text, age numeric, hold boolean, family uuid, version int, comment text, for_group boolean,
             removed numeric, removed_by text, restricted boolean, decider text, folder uuid)
      join seed_who u on u.key = x."by"
      join seed_who d on d.key = x.decider
      left join seed_who r on r.key = x.removed_by
      cross join lateral (select now() - x.age * interval '1 day' as at) t
      left join public.document_categories c on c.name = x.type;`

  // One transaction: the sample data arrives whole or not at all.
  await sql(`
    begin;
    create temp table seed_who on commit drop as
      select split_part(email, '@', 1) as key, id from public.profiles where email like '%@example.com'
      union all
      select 'admin', (select p.id from public.profiles p
                         join public.user_access_roles ur on ur.user_id = p.id
                         join public.access_roles r on r.id = ur.role_id
                        where r.name = 'Administrator' order by p.created_at limit 1);

    insert into public.document_folders (id, client_id, engagement_id, parent_id, name, restricted, created_by, created_at)
    select x.id, case when x.rec = 'client' then x.parent_id end, case when x.rec = 'engagement' then x.parent_id end,
           x.parent, x.name, x.restricted, (select id from seed_who where key = 'admin'), now() - interval '300 days'
      from jsonb_to_recordset(${json(folderRows)}) as x(id uuid, rec text, parent_id uuid, parent uuid, name text, restricted boolean);

    ${documents(E, 'engagement_documents', 'engagement_id')}
    ${documents(C, 'client_documents', 'client_id')}

    insert into public.document_approvals (record, document_id, profile_id, approved_by, approved_at)
    select x.rec, x.doc, w.id, w.id, now() - x.days * interval '1 day'
      from jsonb_to_recordset(${json(approvals)}) as x(rec text, doc uuid, who text, days numeric)
      join seed_who w on w.key = x.who;

    insert into public.document_access (folder_id, family_id, profile_id)
    select x.folder, x.family, w.id
      from jsonb_to_recordset(${json(access)}) as x(folder uuid, family uuid, who text)
      join seed_who w on w.key = x.who;

    insert into public.document_access (folder_id, family_id, profile_id, team_id, can_edit)
    select x.folder, x.family, w.id, t.id, false
      from jsonb_to_recordset(${json(shares)}) as x(folder uuid, family uuid, who text, team text)
      left join seed_who w on w.key = x.who
      left join public.teams t on t.name = x.team
    on conflict do nothing;

    insert into public.document_events (record, document_id, family_id, file_name, action, actor, detail, created_at)
    select x.rec, x.doc, x.family, x.file, x.action, w.id, x.detail, now() - x.days * interval '1 day'
      from jsonb_to_recordset(${json(events)}) as x(rec text, doc uuid, family uuid, file text, action text, who text, days numeric, detail text)
      join seed_who w on w.key = x.who;

    -- A history for every file that has none, the first sample files included:
    -- what its own row says happened to it, and a few times it was opened.
    with docs as (
      select 'engagement' as record, id, family_id, file_name, version, uploaded_by, created_at, approval_state, submitted_by,
             submitted_at, decided_by, decided_at, decision_comment, on_hold, hold_by, hold_at, archived_at, archived_by
        from public.engagement_documents
      union all
      select 'client', id, family_id, file_name, version, uploaded_by, created_at, approval_state, submitted_by,
             submitted_at, decided_by, decided_at, decision_comment, on_hold, hold_by, hold_at, archived_at, archived_by
        from public.client_documents
    ), fresh as (
      select * from docs d
       where not exists (select 1 from public.document_events e
                          where e.document_id = d.id and e.action in ('uploaded', 'version_added'))
    )
    insert into public.document_events (record, document_id, family_id, file_name, action, actor, detail, created_at)
    select record, id, family_id, file_name, case when version > 1 then 'version_added' else 'uploaded' end, uploaded_by, null, created_at
      from fresh
    union all
    select record, id, family_id, file_name, 'submitted', submitted_by, null, submitted_at from fresh where submitted_at is not null
    union all
    select record, id, family_id, file_name, approval_state, decided_by, decision_comment, decided_at
      from fresh where approval_state in ('approved', 'sent_back') and decided_at is not null
    union all
    select record, id, family_id, file_name, 'hold_set', hold_by, null, hold_at
      from fresh f
     where on_hold and hold_at is not null
       and not exists (select 1 from public.document_events e where e.document_id = f.id and e.action = 'hold_set')
    union all
    select record, id, family_id, file_name, 'removed', archived_by, null, archived_at from fresh where archived_at is not null
    union all
    select f.record, f.id, f.family_id, f.file_name, 'opened',
           (select p.id from public.profiles p where p.status = 'active' and f.id is not null order by random() limit 1),
           null, f.created_at + (coalesce(f.archived_at, now()) - f.created_at) * random()
      from fresh f, generate_series(1, 3) as n
     where random() < 0.6;
    commit;`)
} catch (error) {
  // Nothing was filed, so the stored files would only be orphans.
  for (const [bucket, path] of stored) {
    await fetch(`https://${REF}.supabase.co/storage/v1/object/${bucket}/${path}`, { method: 'DELETE', headers: storage })
  }
  fail(`${error.message}\nNothing was added.`)
}
console.log(`${folderRows.length} folders and ${rows.length} files added, each with its history`)

// ---------------------------------------------------------------- sample files
// Each is a real, small file of its kind, saying what it stands in for.

function sampleFile(f) {
  const title = f.file.replace(/\.[^.]+$/, '')
  const line = `${f.type} for ${f.on}. Sample file.`
  const ending = f.file.slice(f.file.lastIndexOf('.') + 1)
  const text = (value) => Buffer.from(value, 'utf8')
  switch (ending) {
    case 'pdf': return samplePdf(title, line)
    case 'docx': return sampleDocx(title, line)
    case 'xlsx': return sampleXlsx(title, line)
    case 'pptx': return samplePptx(title, line)
    case 'odt': return sampleOdt(title, line)
    case 'png': return samplePng()
    case 'md': return text(`# ${title}\n\n${line}\n\n## Notes\n\n- First point\n- Second point\n`)
    case 'txt': return text(`${title}\n\n${line}\n\nA01  Link down\nA02  Power failure\nA03  High temperature\n`)
    case 'csv': return text(`id,item,status,value\n1,${title},Open,120\n2,${f.on},Closed,85\n3,Sample row,Open,42\n`)
    case 'json': return text(`${JSON.stringify({ title, about: line, fields: [{ name: 'id', type: 'integer' }, { name: 'reading', type: 'number' }] }, null, 2)}\n`)
    case 'xml': return text(`<?xml version="1.0" encoding="UTF-8"?>\n<export title="${xml(title)}">\n  <note>${xml(line)}</note>\n  <rule id="1" name="Sample rule"/>\n</export>\n`)
    case 'rtf': return text(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Helvetica;}}\\f0\\fs32 ${title}\\par\\fs22 ${line}\\par}`)
    case 'eml': return text(
      ['From: Sample Sender <sender@example.com>', 'To: Sample Recipient <recipient@example.com>', `Subject: ${title}`,
        'Date: Mon, 02 Nov 2026 09:00:00 +0000', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', line, ''].join('\r\n'))
    case 'drawio': return text(
      `<mxfile host="app.diagrams.net"><diagram name="Page-1" id="sample"><mxGraphModel dx="800" dy="600" grid="1" gridSize="10"><root>` +
      `<mxCell id="0"/><mxCell id="1" parent="0"/>` +
      `<mxCell id="2" value="${xml(title)}" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="80" y="80" width="200" height="60" as="geometry"/></mxCell>` +
      `<mxCell id="3" value="Sample service" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="400" y="80" width="160" height="60" as="geometry"/></mxCell>` +
      `<mxCell id="4" style="endArrow=classic;html=1;" edge="1" parent="1" source="2" target="3"><mxGeometry relative="1" as="geometry"/></mxCell>` +
      `</root></mxGraphModel></diagram></mxfile>\n`)
    default: return fail(`${f.file}: no sample for .${ending}.`)
  }
}

function xml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** A one-page PDF saying what it stands in for. */
function samplePdf(title, line) {
  const esc = (t) => t.replace(/[\\()]/g, '\\$&')
  const stream = `BT /F1 20 Tf 72 740 Td (${esc(title)}) Tj ET\nBT /F1 11 Tf 72 710 Td (${esc(line)}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const start = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

/** A zip with nothing compressed, which is all an Office file needs to be. */
function zip(entries) {
  const files = []
  const directory = []
  let offset = 0
  for (const [name, content] of entries) {
    const data = Buffer.from(content, 'utf8')
    const label = Buffer.from(name, 'utf8')
    const sum = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(sum, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(label.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(0x21, 14)
    entry.writeUInt32LE(sum, 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(label.length, 28)
    entry.writeUInt32LE(offset, 42)
    files.push(local, label, data)
    directory.push(entry, label)
    offset += local.length + label.length + data.length
  }
  const listing = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(listing.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...files, listing, end])
}

function sampleDocx(title, line) {
  const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  return zip([
    ['[Content_Types].xml', contentTypes([['word/document.xml', 'wordprocessingml.document.main']])],
    ['_rels/.rels', rels([['officeDocument', 'word/document.xml']])],
    ['word/document.xml',
      `${XML_HEAD}<w:document xmlns:w="${w}"><w:body>` +
      `<w:p><w:r><w:rPr><w:b/><w:sz w:val="36"/></w:rPr><w:t>${xml(title)}</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>${xml(line)}</w:t></w:r></w:p>` +
      `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`],
  ])
}

function sampleXlsx(title, line) {
  const s = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const cell = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`
  const number = (ref, value) => `<c r="${ref}"><v>${value}</v></c>`
  return zip([
    ['[Content_Types].xml', contentTypes([['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet']])],
    ['_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${XML_HEAD}<workbook xmlns="${s}" xmlns:r="${OFFICE}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([['worksheet', 'worksheets/sheet1.xml']])],
    ['xl/worksheets/sheet1.xml',
      `${XML_HEAD}<worksheet xmlns="${s}"><sheetData>` +
      `<row r="1">${cell('A1', title)}</row><row r="2">${cell('A2', line)}</row>` +
      `<row r="4">${cell('A4', 'Item')}${cell('B4', 'Amount')}</row>` +
      `<row r="5">${cell('A5', 'First line')}${number('B5', 1200)}</row>` +
      `<row r="6">${cell('A6', 'Second line')}${number('B6', 850)}</row>` +
      `</sheetData></worksheet>`],
  ])
}

function samplePptx(title, line) {
  const a = 'http://schemas.openxmlformats.org/drawingml/2006/main'
  const p = 'http://schemas.openxmlformats.org/presentationml/2006/main'
  const ns = `xmlns:a="${a}" xmlns:r="${OFFICE}" xmlns:p="${p}"`
  const empty = `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>`
  const box = (id, name, y, height, size, value) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="685800" y="${y}"/><a:ext cx="7772400" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB" sz="${size}"/><a:t>${xml(value)}</a:t></a:r></a:p></p:txBody></p:sp>`
  const colour = (name, value) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  const line3 = `<a:ln w="9525">${fill}</a:ln>`.repeat(3)
  const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>'
  return zip([
    ['[Content_Types].xml', contentTypes([
      ['ppt/presentation.xml', 'presentationml.presentation.main'],
      ['ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'],
      ['ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'],
      ['ppt/slides/slide1.xml', 'presentationml.slide'],
      ['ppt/theme/theme1.xml', 'theme'],
    ])],
    ['_rels/.rels', rels([['officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml',
      `${XML_HEAD}<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
      `<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['theme', 'theme/theme1.xml']])],
    ['ppt/slideMasters/slideMaster1.xml',
      `${XML_HEAD}<p:sldMaster ${ns}><p:cSld><p:spTree>${empty}</p:spTree></p:cSld>` +
      `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
      `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`],
    ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']])],
    ['ppt/slideLayouts/slideLayout1.xml',
      `${XML_HEAD}<p:sldLayout ${ns} type="blank"><p:cSld name="Blank"><p:spTree>${empty}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`],
    ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['slideMaster', '../slideMasters/slideMaster1.xml']])],
    ['ppt/slides/slide1.xml',
      `${XML_HEAD}<p:sld ${ns}><p:cSld><p:spTree>${empty}${box(2, 'Title', 1371600, 1143000, 3200, title)}${box(3, 'Text', 2743200, 914400, 1800, line)}</p:spTree></p:cSld>` +
      `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`],
    ['ppt/slides/_rels/slide1.xml.rels', rels([['slideLayout', '../slideLayouts/slideLayout1.xml']])],
    ['ppt/theme/theme1.xml',
      `${XML_HEAD}<a:theme xmlns:a="${a}" name="Sample"><a:themeElements><a:clrScheme name="Sample">` +
      `<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>` +
      colour('dk2', '1F2937') + colour('lt2', 'E5E7EB') + colour('accent1', '2563EB') + colour('accent2', '059669') + colour('accent3', 'D97706') +
      colour('accent4', 'DC2626') + colour('accent5', '7C3AED') + colour('accent6', '0891B2') + colour('hlink', '2563EB') + colour('folHlink', '7C3AED') +
      `</a:clrScheme><a:fontScheme name="Sample"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
      `<a:fmtScheme name="Sample"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line3}</a:lnStyleLst>` +
      `<a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst>` +
      `<a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`],
  ])
}

function sampleOdt(title, line) {
  const o = 'urn:oasis:names:tc:opendocument:xmlns'
  const type = 'application/vnd.oasis.opendocument.text'
  return zip([
    // First and uncompressed, which is how the format names itself.
    ['mimetype', type],
    ['META-INF/manifest.xml',
      `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="${o}:manifest:1.0" manifest:version="1.2">` +
      `<manifest:file-entry manifest:full-path="/" manifest:media-type="${type}"/>` +
      `<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`],
    ['content.xml',
      `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="${o}:office:1.0" xmlns:text="${o}:text:1.0" office:version="1.2">` +
      `<office:body><office:text><text:h text:outline-level="1">${xml(title)}</text:h><text:p>${xml(line)}</text:p></office:text></office:body></office:document-content>`],
  ])
}

/** A small picture: a soft blue card with a darker band across the top. */
function samplePng() {
  const width = 320
  const height = 200
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = y < 36 ? [37, 99, 235] : (x + y) % 40 < 20 ? [219, 234, 254] : [191, 219, 254]
      raw.set([r, g, b], row + 1 + x * 3)
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
