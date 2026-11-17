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
  'Teams',
  'Settings',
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
  'Bug Reports',
  'Feature Requests',
  'Users & Access Roles',
  // Read opens the Documents page (Own: the files you uploaded); Write changes
  // a file's details; Delete removes other people's files and restores or
  // erases removed ones.
  'Documents',
] as const
// Entities where only Read applies; the form greys out the other columns.
export const ACCESS_READONLY_ENTITIES: readonly string[] = []

/**
 * Entities with no useful notion of "my own", so the matrix offers only All or
 * None. Own here would be a control that silently did nothing:
 *  - Bug Reports is write-only, and a bug you log is always your own.
 *  - Users & Access Roles scoped to yourself couldn't administer anyone.
 *
 * Mirrored server-side in access_role_administration.
 */
export const ACCESS_NO_OWN_ENTITIES: readonly string[] = ['Bug Reports', 'Users & Access Roles']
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

export const DAY_MS = 86_400_000

// Supabase hashes passwords with bcrypt, which ignores bytes past 72, so a
// longer password would silently be cut short.
export const PASSWORD_MAX = 72

// The drawer slide, which the shell's navigation waits for. One number, so the
// animation and the wait can't drift apart.
export const SLIDE_MS = 320

// How long reference data such as permissions stays fresh before a refetch.
export const REFERENCE_STALE_MS = 5 * 60 * 1000
