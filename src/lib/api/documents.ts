import { invokeMutation, invokeQuery, type FunctionName } from '@/lib/api/invoke'
import type { ApprovalState, DocumentMetadata } from '@/lib/document-types'

// Two halves: the file actions every document-carrying function shares (they
// take the function, since all share the handlers), and the Documents page's
// own function.

export function updateRecordDocument(fn: FunctionName, input: { documentId: string; metadata: DocumentMetadata }) {
  return invokeMutation<{ message: string }>(fn, 'update_document', input)
}

export function restoreRecordDocument(fn: FunctionName, documentId: string) {
  return invokeMutation<{ message: string }>(fn, 'restore_document', { documentId })
}

export function purgeRecordDocument(fn: FunctionName, documentId: string) {
  return invokeMutation<{ message: string }>(fn, 'purge_document', { documentId })
}

const FN = 'document_administration' as const

/** The records the Documents page lists. */
export type RegisterRecord = 'engagement' | 'client'

/** One file on the Documents page: its own facts, and whose it is. */
export interface RegisterDocument {
  id: string
  record: RegisterRecord
  recordId: string
  recordName: string
  /** The engagement is archived (the file is history, not work). */
  recordArchived: boolean
  clientId: string
  clientName: string
  /** The engagement's kind of work; null on a client's own files. */
  workType: string | null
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
  familyId: string
  version: number
  versionCount: number
  archivedAtUtc: string | null
  updatedAtUtc: string | null
  updatedByDisplayName: string | null
  approvalState: ApprovalState
  onHold: boolean
  /** The first day it may be deleted; null when its type has no retention. */
  retainUntil: string | null
}

/** One file's approval, hold and retention, and what the caller may do about them. */
export interface FileApproval {
  state: ApprovalState
  submittedByDisplayName: string | null
  submittedAtUtc: string | null
  decidedByDisplayName: string | null
  /** Whose delegate decided, when someone stood in. */
  decidedForDisplayName: string | null
  decidedAtUtc: string | null
  decisionComment: string | null
  canSubmit: boolean
  canDecide: boolean
  /** Why the caller can't decide a waiting file. */
  decideReason: string | null
  actingForDisplayName: string | null
  onHold: boolean
  canHold: boolean
  retainUntil: string | null
  /** Still inside its retention period today. */
  retained: boolean
}

export interface DocumentDashboard {
  awaitingMe: RegisterDocument[]
  awaitingMeCount: number
  recent: RegisterDocument[]
  byState: Record<ApprovalState, number>
  onHold: number
}

/** How many years an approved file of one type is kept; null for no retention. */
export interface RetentionEntry {
  documentType: string
  years: number | null
}

export type EffectiveFilter = '' | 'in_force' | 'expiring' | 'expired'

export interface RegisterFilters {
  search: string
  records: string[]
  types: string[]
  statuses: string[]
  clientIds: string[]
  workTypes: string[]
  effective: EffectiveFilter
  approvalStates: string[]
  /** On hold, or still inside its retention period. */
  kept: boolean
}

export function listDocumentRegister(filters: RegisterFilters, offset: number, limit: number) {
  return invokeQuery<{ documents: RegisterDocument[]; total: number }>(FN, {
    action: 'list',
    search: filters.search || undefined,
    records: filters.records.join(',') || undefined,
    types: filters.types.join(',') || undefined,
    statuses: filters.statuses.join(',') || undefined,
    clientIds: filters.clientIds.join(',') || undefined,
    workTypes: filters.workTypes.join(',') || undefined,
    effective: filters.effective || undefined,
    approvalStates: filters.approvalStates.join(',') || undefined,
    kept: filters.kept ? 'true' : undefined,
    offset: String(offset),
    limit: String(limit),
  })
}

export function getDocumentFacets() {
  return invokeQuery<{ clients: { id: string; name: string }[]; types: string[]; workTypes: string[] }>(FN, {
    action: 'facets',
  })
}

export function getDocumentVersions(record: RegisterRecord, familyId: string) {
  return invokeQuery<{ versions: RegisterDocument[] }>(FN, { action: 'versions', record, familyId }).then(
    (r) => r.versions,
  )
}

export function getRegisterDocumentUrl(record: RegisterRecord, documentId: string) {
  return invokeQuery<{ url: string; fileName: string }>(FN, { action: 'document_url', record, documentId })
}

export function updateRegisterDocument(input: { record: RegisterRecord; documentId: string; metadata: DocumentMetadata }) {
  return invokeMutation<{ message: string }>(FN, 'update', input)
}

export function getFileApproval(record: RegisterRecord, documentId: string) {
  return invokeQuery<{ approval: FileApproval }>(FN, { action: 'approval', record, documentId }).then((r) => r.approval)
}

export function submitFile(input: { record: RegisterRecord; documentId: string }) {
  return invokeMutation<{ message: string }>(FN, 'submit', input)
}

export function decideFile(input: { record: RegisterRecord; documentId: string; decision: 'approved' | 'sent_back'; comment: string }) {
  return invokeMutation<{ message: string }>(FN, 'decide', input)
}

export function setFileHold(input: { record: RegisterRecord; documentId: string; onHold: boolean }) {
  return invokeMutation<{ message: string }>(FN, 'set_hold', input)
}

export function getDocumentDashboard() {
  return invokeQuery<DocumentDashboard>(FN, { action: 'dashboard' })
}

export function getRetention() {
  return invokeQuery<{ retention: RetentionEntry[] }>(FN, { action: 'retention' }).then((r) => r.retention)
}

export function saveRetention(retention: RetentionEntry[]) {
  return invokeMutation<{ message: string }>(FN, 'save_retention', { retention })
}
