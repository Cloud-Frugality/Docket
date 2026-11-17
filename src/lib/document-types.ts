// What a stored file is. A client's or engagement's file takes its type from
// the document categories (Settings, Lists); these are the fixed parts. The
// server copy in _shared/document-rules.ts is the one that counts, and a test
// fails if these drift.

export type DocumentRecord = 'engagement' | 'client' | 'feature_request'

/** What a feature request's attachment may be. */
export const FEATURE_REQUEST_DOCUMENT_TYPES = ['Specification', 'Screenshot', 'Other'] as const

export const DOCUMENT_STATUSES = ['Draft', 'Final', 'Signed'] as const
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number]

// Where a file stands with its approvers. Mirrored in _shared/file-approval.ts
// and drift-tested.
export const APPROVAL_STATES = ['none', 'pending', 'approved', 'sent_back'] as const
export type ApprovalState = (typeof APPROVAL_STATES)[number]
export const APPROVAL_STATE_LABELS: Record<ApprovalState, string> = {
  none: 'Not Submitted',
  pending: 'Awaiting Approval',
  approved: 'Approved',
  sent_back: 'Sent Back',
}
export const MAX_DECISION_COMMENT = 2000
export const MAX_RETENTION_YEARS = 100

export const MAX_DOCUMENT_REFERENCE = 100
export const MAX_DOCUMENT_NOTE = 500

/** What the Document Details drawer collects for each file. */
export interface DocumentMetadata {
  documentType: string
  status: DocumentStatus
  reference: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
  note: string | null
}

/** How the record reads in the register and its filters. */
export const DOCUMENT_RECORD_LABEL: Record<'engagement' | 'client', string> = {
  engagement: 'Engagement',
  client: 'Client',
}
