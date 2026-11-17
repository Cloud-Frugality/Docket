// What a file can be, per record. The server copy in _shared/document-rules.ts
// is the one that counts, and a test fails if these drift.

export type DocumentRecord = 'engagement' | 'client' | 'feature_request'

export const DOCUMENT_TYPES: Record<DocumentRecord, readonly string[]> = {
  engagement: [
    'RFP',
    'Proposal',
    'Proposal Content',
    'Solution Design',
    'Pricing Model',
    'Statement of Work',
    'Contract',
    'Service Level Agreement',
    'Purchase Order',
    'Change Request',
    'Change Variance Order',
    'Renewal',
    'Project Plan',
    'Status Report',
    'Meeting Minutes',
    'Acceptance Sign-off',
    'Handover Document',
    'Invoice',
    'Other',
  ],
  client: [
    'Non-Disclosure Agreement',
    'Master Services Agreement',
    'Contract',
    'Service Level Agreement',
    'Purchase Order',
    'Renewal',
    'Termination Notice',
    'Company Registration',
    'Other',
  ],
  feature_request: ['Specification', 'Screenshot', 'Other'],
}

/** Binding paper: these also ask for a reference and an effective window. */
export const BINDING_DOCUMENT_TYPES: readonly string[] = [
  'Statement of Work',
  'Contract',
  'Service Level Agreement',
  'Purchase Order',
  'Change Variance Order',
  'Renewal',
  'Non-Disclosure Agreement',
  'Master Services Agreement',
]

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

export const isBindingType = (type: string) => BINDING_DOCUMENT_TYPES.includes(type)

/** How the record reads in the register and its filters. */
export const DOCUMENT_RECORD_LABEL: Record<'engagement' | 'client', string> = {
  engagement: 'Engagement',
  client: 'Client',
}
