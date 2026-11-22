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
  /** Its answers to its category's own fields, by field key. */
  custom: Record<string, string>
}

// The fields a document category asks for. Mirrored in
// _shared/document-fields.ts and drift-tested.
export const FIELD_TYPES = ['text', 'number', 'date', 'choice'] as const
export type FieldType = (typeof FIELD_TYPES)[number]
export const FIELD_TYPE_LABELS: Record<FieldType, string> = { text: 'Text', number: 'Number', date: 'Date', choice: 'Choice' }
export const MAX_CATEGORY_FIELDS = 12
export const MAX_FIELD_LABEL = 60
export const MAX_FIELD_VALUE = 200

/** One field of a category. `key` is what a file's answer is stored under, so it never changes. */
export interface CategoryField {
  key: string
  label: string
  type: FieldType
  /** What a choice field offers; empty on the other types. */
  options: string[]
  required: boolean
}

// What a file's history records, and how each line reads before the person's
// name. Mirrored in _shared/document-events.ts and drift-tested.
export const DOCUMENT_EVENTS = [
  'uploaded',
  'version_added',
  'opened',
  'details_changed',
  'moved',
  'submitted',
  'approval_recorded',
  'approved',
  'sent_back',
  'hold_set',
  'hold_lifted',
  'access_changed',
  'removed',
  'restored',
  'deleted',
  'retention_extended',
  'disposed',
] as const
export type DocumentEvent = (typeof DOCUMENT_EVENTS)[number]
export const DOCUMENT_EVENT_LABELS: Record<DocumentEvent, string> = {
  uploaded: 'Uploaded',
  version_added: 'New version added',
  opened: 'Opened',
  details_changed: 'Details changed',
  moved: 'Moved',
  submitted: 'Sent for approval',
  approval_recorded: 'Approval given',
  approved: 'Approved',
  sent_back: 'Sent back',
  hold_set: 'Put on hold',
  hold_lifted: 'Hold lifted',
  access_changed: 'Access changed',
  removed: 'Removed',
  restored: 'Restored',
  deleted: 'Deleted for good',
  retention_extended: 'Retention extended',
  disposed: 'Disposed of at the end of retention',
}

/** How the record reads in the register and its filters. */
export const DOCUMENT_RECORD_LABEL: Record<'engagement' | 'client', string> = {
  engagement: 'Engagement',
  client: 'Client',
}
