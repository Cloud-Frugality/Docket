// The grades and roles a rate card prices. Mirrored in _shared/vocabularies.ts
// and drift-tested.
export const LEVELS = ['Graduate', 'Junior', 'Intermediate', 'Senior', 'Principal', 'Architect', 'Oversight'] as const
export const RESOURCE_ROLES = [
  'Developer',
  'Support Engineer',
  'Service Delivery Manager',
  'Product Owner',
  'Operations Manager',
  'Practice Head',
  'Architect',
  'Project Manager',
  'Business Analyst',
] as const
// --- Bug logging (the rail's Log a Bug form) -------------------------------
// bug_administration rejects anything outside these four lists, so change both
// together.

// Where in the app the defect was seen. Prefilled from the current route.
export const BUG_LOCATIONS = [
  'Sign In',
  'Navigation / Shell',
  'Client Management',
  'Engagement Management',
  'Documents',
  'Users',
  'Rate Cards',
  'Other',
] as const

export const DEFECT_TYPES = [
  'Functionality',
  'Usability',
  'UI / Visual',
  'Performance',
  'Data / Incorrect Values',
  'Security',
  'Compatibility',
  'Other',
] as const

export const BUG_SEVERITIES = ['Low', 'Medium', 'High', 'Critical'] as const
export const BROWSERS = ['Chrome', 'Edge', 'Firefox', 'Safari', 'Other'] as const

// --- Feature requests (the rail's Request a Feature form + voting board) -----
// feature_request_administration rejects anything outside these, so change both
// together. Areas reuse BUG_LOCATIONS so they read the same on both boards.
export const FEATURE_TYPES = [
  'New Feature',
  'Enhancement',
  'Integration',
  'UX Improvement',
  'Reporting',
  'Performance',
  'Other',
] as const
// How much the requester thinks it would help. Deliberately not a priority,
// since everyone rates their own request critical; votes do that job.
export const FEATURE_IMPACTS = ['Nice to have', 'Would save time', 'Blocking me', 'Crucial'] as const
export const FEATURE_STATUSES = ['Open', 'Under Review', 'Planned', 'In Progress', 'Shipped', 'Declined'] as const

// The access-role matrix's rows (entities) and columns (actions). Must stay in
// step with the server's copy in access_role_administration.
export const ACCESS_ENTITIES = [
  'Clients',
  'Engagements',
  'Users',
  'Rate Cards',
  'Bug Reports',
  'Feature Requests',
  'Users & Access Roles',
  // Read opens the Documents page (Own: the files you uploaded); Write changes
  // a file's details; Delete removes other people's files and restores or
  // erases removed ones.
  'Documents',
  // Team rules apply on top: a team admin writes their team's templates, a
  // global admin any.
  'Templates',
] as const
// Entities where only Read applies; the form greys out the other columns.
export const ACCESS_READONLY_ENTITIES: readonly string[] = []

/**
 * Entities with no useful notion of "my own", so the matrix offers only All or
 * None. Own here would be a control that silently did nothing:
 *  - Rate Cards is organisation-wide reference data.
 *  - Bug Reports is write-only, and a bug you log is always your own.
 *  - Users & Access Roles scoped to yourself couldn't administer anyone.
 *
 * Mirrored server-side in access_role_administration.
 */
export const ACCESS_NO_OWN_ENTITIES: readonly string[] = [
  'Rate Cards',
  'Bug Reports',
  'Users & Access Roles',
  // Teams already decide which templates you see.
  'Templates',
]
// Write covers both create and update.
export const ACCESS_ACTIONS = ['read', 'write', 'delete'] as const
export type AccessAction = (typeof ACCESS_ACTIONS)[number]

// The pages a role can land on after sign-in, each gated by an entity's Read
// (you can't land where you can't look). `entity` must be a member of
// ACCESS_ENTITIES; mirrored server-side in access_role_administration.
export const LANDING_PAGES: readonly {
  path: string
  label: string
  entity: string
}[] = [
  { path: '/clients', label: 'Client Management', entity: 'Clients' },
  { path: '/engagements', label: 'Engagement Management', entity: 'Engagements' },
  { path: '/documents', label: 'Documents', entity: 'Documents' },
  { path: '/templates', label: 'Templates', entity: 'Templates' },
  { path: '/users', label: 'Users', entity: 'Users' },
] as const
// A person's role within one team. Mirrored in _shared/vocabularies.ts and
// drift-tested.
export const TEAM_ROLES = ['member', 'team_admin'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]
export const TEAM_ROLE_LABELS: Record<TeamRole, string> = { member: 'Member', team_admin: 'Team Admin' }
// A team's region and default currency. Mirrored in _shared/vocabularies.ts and
// drift-tested.
export const REGIONS = ['Africa', 'Americas', 'Asia Pacific', 'Europe', 'Middle East'] as const
export const CURRENCIES = ['ZAR', 'USD', 'GBP', 'EUR', 'KES', 'AED', 'AUD'] as const

// The organisation's time zone and date format (date-fns patterns). Mirrored in
// _shared/vocabularies.ts and drift-tested.
export const TIME_ZONES = [
  'Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Lagos', 'Africa/Cairo',
  'Europe/London', 'Europe/Dublin', 'Europe/Amsterdam', 'Europe/Berlin', 'Europe/Paris',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo',
  'Australia/Perth', 'Australia/Sydney', 'Pacific/Auckland',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Sao_Paulo',
  'UTC',
] as const
export const DATE_FORMATS = ['dd MMM yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'] as const
export type Currency = (typeof CURRENCIES)[number]
export const CURRENCY_NAMES: Record<string, string> = {
  ZAR: 'South African Rand',
  USD: 'United States Dollar',
  GBP: 'British Pound',
  EUR: 'Euro',
  KES: 'Kenyan Shilling',
  AED: 'UAE Dirham',
  AUD: 'Australian Dollar',
}
/** What a money cell shows before the figure. */
export const CURRENCY_SYMBOLS: Record<string, string> = {
  ZAR: 'R',
  USD: '$',
  GBP: '£',
  EUR: '€',
  KES: 'KSh',
  AED: 'AED',
  AUD: 'A$',
}

// Templates. Mirrored in _shared/template-rules.ts and drift-tested.
export const TEMPLATE_FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'currency',
  'date',
  'select',
  'multi_select',
  'boolean',
  'table',
] as const
export type TemplateFieldType = (typeof TEMPLATE_FIELD_TYPES)[number]
export const TEMPLATE_FIELD_TYPE_LABELS: Record<TemplateFieldType, string> = {
  text: 'Text',
  textarea: 'Long Text',
  number: 'Number',
  currency: 'Currency',
  date: 'Date',
  select: 'Pick One',
  multi_select: 'Pick Several',
  boolean: 'Yes or No',
  table: 'Table',
}
export const EDIT_MODES = ['open', 'ai_only', 'locked', 'removable'] as const
export type EditMode = (typeof EDIT_MODES)[number]
export const EDIT_MODE_LABELS: Record<EditMode, string> = {
  open: 'Open',
  ai_only: 'AI Only',
  locked: 'Locked',
  removable: 'Removable',
}
/** What each mode lets a document's author do, in the editor's own words. */
export const EDIT_MODE_HINTS: Record<EditMode, string> = {
  open: 'Edited directly, and by AI instruction.',
  ai_only: 'Changed only by AI instruction.',
  locked: 'Fixed text. Only its placeholder values change.',
  removable: 'Left in or taken out when the document is made, never altered.',
}
export const TEMPLATE_STATUSES = ['draft', 'published', 'archived'] as const
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number]
export const TEMPLATE_STATUS_LABELS: Record<TemplateStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
}
// Generated documents. Mirrored in _shared/document-generation.ts and drift-tested.
export const GENERATED_DOCUMENT_STATUSES = ['draft', 'in_review', 'approved', 'rejected', 'final', 'superseded'] as const
export type GeneratedDocumentStatus = (typeof GENERATED_DOCUMENT_STATUSES)[number]
export const GENERATED_DOCUMENT_STATUS_LABELS: Record<GeneratedDocumentStatus, string> = {
  draft: 'Draft',
  in_review: 'In Review',
  approved: 'Approved',
  rejected: 'Rejected',
  final: 'Final',
  superseded: 'Superseded',
}
// A draft's AI instructions and the changes they propose. Mirrored in
// _shared/document-review.ts and drift-tested.
export const REVISION_REQUEST_STATUSES = ['pending', 'processing', 'processed', 'failed'] as const
export type RevisionRequestStatus = (typeof REVISION_REQUEST_STATUSES)[number]
export const REVISION_REQUEST_STATUS_LABELS: Record<RevisionRequestStatus, string> = {
  pending: 'Waiting',
  processing: 'Processing',
  processed: 'Processed',
  failed: 'Failed',
}
// A submitted document's two approval steps and their decisions. Mirrored in
// _shared/document-approval.ts and drift-tested.
export const APPROVAL_STEPS = ['content', 'value'] as const
export type ApprovalStep = (typeof APPROVAL_STEPS)[number]
export const APPROVAL_STEP_LABELS: Record<ApprovalStep, string> = { content: 'Content Approval', value: 'Value Sign-Off' }
export const APPROVAL_DECISIONS = ['approved', 'rejected', 'changes_requested'] as const
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number]
export const APPROVAL_DECISION_LABELS: Record<ApprovalDecision | 'pending', string> = {
  pending: 'Waiting',
  approved: 'Approved',
  rejected: 'Rejected',
  changes_requested: 'Changes Requested',
}
export const MAX_APPROVAL_COMMENT = 2000
export const REVISION_STATUSES = ['proposed', 'accepted', 'rejected', 'edited'] as const
export type RevisionStatus = (typeof REVISION_STATUSES)[number]
export const MAX_INSTRUCTION = 4000
export const MAX_REVISION_NOTE = 1000
export const MAX_UNLOCK_REASON = 1000
export const MAX_SECTION_TEXT = 50000
export const TABLE_COLUMN_TYPES = ['text', 'number', 'currency', 'select', 'date'] as const
export const TABLE_COLUMN_SOURCES = [
  { value: 'rate_card_roles', label: 'Rate Card Roles' },
  { value: 'rate_card_levels', label: 'Rate Card Levels' },
] as const

// Stored lowercase and shown by label. Mirrored in _shared/engagement-rules.ts
// and drift-tested.
export const ENGAGEMENT_STATUSES = ['prospective', 'active', 'closed'] as const
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number]
export const ENGAGEMENT_STATUS_LABELS: Record<EngagementStatus, string> = {
  prospective: 'Prospective',
  active: 'Active',
  closed: 'Closed',
}

// Must match the Postgres enum public.industry exactly: the edge functions
// insert these verbatim, so any drift is a runtime error.
export const INDUSTRIES = [
  'Finance',
  'Healthcare',
  'Insurance',
  'Retail',
  'Telecommunications',
  'Logistics',
  'Technology',
  'Energy',
  'Public Sector',
  'Tourism',
  'Banking',
] as const
// Engagement types are data global admins keep, not a constant: see
// useEngagementTypes.

// ISO codes, named by Intl.DisplayNames. A curated list, because the full ISO
// list drowns the dropdown in territories like Bouvet Island.
const COUNTRY_CODES =
  'AE AR AT AU BD BE BG BH BR BW CA CH CL CN CO CR CZ DE DK DO DZ EC EE EG ES ET FI FJ FR GB GH GR HK HR HU ID IE IL IN IQ IS IT JM JO JP KE KH KR KW LB LK LT LU LV MA MT MU MX MY MZ NA NG NL NO NP NZ OM PA PE PH PK PL PT PY QA RO RS RU SA SE SG SI SK SN TH TN TR TW TZ UA UG US UY VE VN ZA ZM ZW'.split(
    ' ',
  )

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

export const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, name: regionNames.of(code) ?? code })).sort(
  (a, b) => a.name.localeCompare(b.name),
)

export const PAGE_SIZE = 12

// How many skeletons a card grid loads with. Not the measured capacity: a wall
// of forty shimmering cards reads as a much longer wait. Callers clamp it to
// their capacity so it never overflows.
export const LOADING_CARDS = 11

// The most an hourly rate may be. Mirrors _shared/validation.ts, which is the
// check that counts; this only spares a round trip to be told no.
export const MAX_RATE = 100_000

export const DAY_MS = 86_400_000

// Supabase hashes passwords with bcrypt, which ignores bytes past 72, so a
// longer password would silently be cut short.
export const PASSWORD_MAX = 72

// The drawer slide, which the shell's navigation waits for. One number, so the
// animation and the wait can't drift apart.
export const SLIDE_MS = 320

// How long reference data such as permissions stays fresh before a refetch.
export const REFERENCE_STALE_MS = 5 * 60 * 1000
