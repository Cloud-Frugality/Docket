// DTO shapes returned by the Supabase Edge Functions. These are API response
// shapes (camelCase), not raw Postgres rows.

import type { EngagementStatus } from '@/lib/constants'

export interface Client {
  id: string
  clientName: string
  shortName: string
  industry: string
  countryCode: string
  primaryContactName: string
  primaryContactEmail: string
  /** Archived clients leave every list; their documents stay. */
  isArchived: boolean
  createdAtUtc: string
  createdByDisplayName: string
  /** Engagements with status 'active'. */
  activeEngagements?: number
  /** All of this client's live (unarchived) engagements. */
  totalEngagements?: number
}

export type { EngagementStatus }

/** A legal entity: who a contract or invoice is actually with.
 *  One of ours (clientId null, an NTT company) or one of a client's. */
export interface LegalEntity {
  id: string
  clientId: string | null
  registeredName: string
  /** "Trading as", when it differs from the registered name. */
  tradingName: string
  registrationNumber: string
  taxNumber: string
  addressLine1: string
  addressLine2: string
  city: string
  province: string
  postalCode: string
  countryCode: string
  /** The side's default: what documents use unless told otherwise. */
  isDefault: boolean
  isActive: boolean
}

export interface LegalEntityInput {
  entityId?: string
  registeredName: string
  tradingName: string
  registrationNumber: string
  taxNumber: string
  addressLine1: string
  addressLine2: string
  city: string
  province: string
  postalCode: string
  countryCode: string
  isActive: boolean
  makeDefault: boolean
}

export interface Engagement {
  id: string
  clientId: string
  engagementName: string
  status: EngagementStatus
  startDate: string
  endDate: string
  engagementTypeId: string
  engagementTypeName: string
  /** The owning team: its members change the engagement, its admins delete it. */
  teamId: string
  teamName: string
  /** Who the contract is between. Null means the owning team's
   *  default NTT entity, and the client's default entity. */
  ourEntityId: string | null
  ourEntityName: string
  clientEntityId: string | null
  clientEntityName: string
  countryCode: string
  reference: string
  description: string
  createdAtUtc: string
  createdByDisplayName: string
}

export type PersonStatus = 'active' | 'disabled'

/** A person, who is always a user: one profiles row keyed by their login id,
 *  created when an administrator invites them. */
export interface Person {
  id: string
  firstName: string
  lastName: string
  email: string
  /** 'disabled' bans the login and zeroes every permission. */
  status: PersonStatus
  /** Past this date (yyyy-MM-dd) the login is disabled automatically. */
  expiresAt: string | null
  /** The access roles their login holds; at least one. */
  roleIds: string[]
  createdAtUtc: string
  createdByDisplayName: string
  /** Their last sign-in; null if they never have. */
  lastSignInAtUtc: string | null
  // What documents and approvals need.
  /** E.164, or ''. */
  phone: string
  countryCode: string
  /** The NTT company they sign for; one of our legal entities. */
  employingEntityId: string | null
  employingEntityName: string
  /** Set with Users & Access Roles write. */
  canSign: boolean
  /** In the organisation's currency; null means no limit. */
  signingLimit: number | null
  /** Who approves in their place, optionally between two dates. */
  delegateId: string | null
  delegateName: string
}

/** A file attached to an engagement, client or feature request. The bytes
 *  stay in a private bucket and are fetched over a short-lived signed URL.
 *
 *  The `can` flags are the server's answer for this caller, so a button is
 *  never offered that the server would refuse. */
export interface StoredDocument {
  id: string
  fileName: string
  contentType: string
  sizeBytes: number
  uploadedByDisplayName: string
  createdAtUtc: string
  documentType: string
  status: 'Draft' | 'Final' | 'Signed'
  reference: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
  note: string | null
  /** Its answers to its category's own fields; absent on a feature request's file. */
  custom?: Record<string, string>
  familyId: string
  version: number
  archivedAtUtc: string | null
  canRemove: boolean
  /** Why Remove is refused, shown on the greyed button. */
  removeRefusal: string | null
  /** A removed file this caller may restore or delete for good. */
  canManageRemoved: boolean
  /** Client and engagement files only: where the approval stands, and what keeps the file. */
  approvalState?: 'none' | 'pending' | 'approved' | 'sent_back'
  onHold?: boolean
  retainUntil?: string | null
}
