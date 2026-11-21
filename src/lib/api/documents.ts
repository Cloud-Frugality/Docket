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
  /** Who removed it; null on a file that is not removed. */
  archivedByDisplayName: string | null
  updatedAtUtc: string | null
  updatedByDisplayName: string | null
  approvalState: ApprovalState
  onHold: boolean
  /** The first day it may be deleted; null when its type has no retention. */
  retainUntil: string | null
  /** The folder it is in; null when it sits directly on its record. */
  folderId: string | null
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
  /** One member approved for a group that needed everyone. */
  decidedForGroup: boolean
  /** The group a waiting file is with; null for the default approvers. */
  approverGroupName: string | null
  /** Every one of its approvers has to approve. */
  requiresAll: boolean
  /** Who can approve a waiting file, and who has where everyone must. */
  approvers: { name: string; approved: boolean }[]
  /** Who approved a settled file, where everyone was asked. */
  approvedByNames: string[]
  /** The caller has an approval to give now. */
  canApprove: boolean
  /** The caller can settle it without the rest of the group. */
  canApproveForGroup: boolean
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


export type EffectiveFilter = '' | 'in_force' | 'expiring' | 'expired'

export interface RegisterFilters {
  search: string
  records: string[]
  types: string[]
  statuses: string[]
  clientIds: string[]
  /** The one client or engagement a folder stands for. */
  recordIds?: string[]
  /** Only the files in this folder. */
  folderId?: string
  workTypes: string[]
  /** Only files these people uploaded. */
  uploaderIds?: string[]
  effective: EffectiveFilter
  approvalStates: string[]
  /** On hold, or still inside its retention period. */
  kept: boolean
  /** The recycle bin: removed files, not the live ones. */
  removed?: boolean
}

export function listDocumentRegister(filters: RegisterFilters, offset: number, limit: number) {
  return invokeQuery<{ documents: RegisterDocument[]; total: number }>(FN, {
    action: 'list',
    search: filters.search || undefined,
    records: filters.records.join(',') || undefined,
    types: filters.types.join(',') || undefined,
    statuses: filters.statuses.join(',') || undefined,
    clientIds: filters.clientIds.join(',') || undefined,
    recordIds: filters.recordIds?.join(',') || undefined,
    folderId: filters.folderId || undefined,
    workTypes: filters.workTypes.join(',') || undefined,
    uploaderIds: filters.uploaderIds?.join(',') || undefined,
    effective: filters.effective || undefined,
    approvalStates: filters.approvalStates.join(',') || undefined,
    kept: filters.kept ? 'true' : undefined,
    removed: filters.removed ? 'true' : undefined,
    offset: String(offset),
    limit: String(limit),
  })
}

export function getDocumentFacets() {
  return invokeQuery<{
    clients: { id: string; name: string }[]
    types: string[]
    workTypes: string[]
    uploaders: { id: string; name: string }[]
  }>(FN, {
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

export function decideFile(input: { record: RegisterRecord; documentId: string; decision: 'approved' | 'sent_back'; comment: string; forGroup?: boolean }) {
  return invokeMutation<{ message: string }>(FN, 'decide', input)
}

export function setFileHold(input: { record: RegisterRecord; documentId: string; onHold: boolean }) {
  return invokeMutation<{ message: string }>(FN, 'set_hold', input)
}

/** A folder on a client or an engagement. The page nests them by parent. */
export interface DocumentFolder {
  id: string
  parentId: string | null
  name: string
}

export function listDocumentFolders(record: RegisterRecord, recordId: string) {
  return invokeQuery<{ folders: DocumentFolder[] }>(FN, { action: 'folders', record, recordId }).then((r) => r.folders)
}

export function createDocumentFolder(input: { record: RegisterRecord; recordId: string; parentId: string | null; name: string }) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create_folder', input)
}

export function renameDocumentFolder(input: { folderId: string; name: string }) {
  return invokeMutation<{ message: string }>(FN, 'rename_folder', input)
}

export function deleteDocumentFolder(folderId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_folder', { folderId })
}

/** Into a folder of the file's own record, or with null back onto the record. */
export function moveDocument(input: { record: RegisterRecord; documentId: string; folderId: string | null }) {
  return invokeMutation<{ message: string }>(FN, 'move_document', input)
}

export function getDocumentDashboard() {
  return invokeQuery<DocumentDashboard>(FN, { action: 'dashboard' })
}

