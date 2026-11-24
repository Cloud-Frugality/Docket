import { invokeMutation, invokeQuery, type FunctionName } from '@/lib/api/invoke'
import type { DocumentEvent } from '@/lib/document-types'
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
  /** Its answers to its category's own fields, by field key. */
  custom: Record<string, string>
  /** Only the people and teams named for it see it. */
  restricted: boolean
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
  /** Only the files in no folder, directly on their record. */
  direct?: boolean
  workTypes: string[]
  /** Only files these people uploaded. */
  uploaderIds?: string[]
  /** Only files these people removed. */
  removedByIds?: string[]
  effective: EffectiveFilter
  approvalStates: string[]
  /** On hold, or still inside its retention period. */
  kept: boolean
  /** The recycle bin: removed files, not the live ones. */
  removed?: boolean
  /** Only what someone shared with the caller. */
  shared?: boolean
  /** Only files whose retention has run out and that nothing holds. */
  due?: boolean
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
    direct: filters.direct ? 'true' : undefined,
    workTypes: filters.workTypes.join(',') || undefined,
    uploaderIds: filters.uploaderIds?.join(',') || undefined,
    removedByIds: filters.removedByIds?.join(',') || undefined,
    effective: filters.effective || undefined,
    approvalStates: filters.approvalStates.join(',') || undefined,
    kept: filters.kept ? 'true' : undefined,
    removed: filters.removed ? 'true' : undefined,
    shared: filters.shared ? 'true' : undefined,
    due: filters.due ? 'true' : undefined,
    offset: String(offset),
    limit: String(limit),
  })
}

/** How many files the caller may see: on each client in all, and on each
 *  client's own files or engagement (keyed `kind:id`). Nothing means none. */
export interface FileCounts {
  clients: Record<string, number>
  records: Record<string, number>
  /** By folder id. Given, the tree shows only these folders and the ones above them. */
  folders?: Record<string, number>
}

export function getDocumentFacets() {
  return invokeQuery<{
    clients: { id: string; name: string }[]
    types: string[]
    workTypes: string[]
    uploaders: { id: string; name: string }[]
    counts: FileCounts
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

/** One line of the disposal record: a file destroyed at the end of its retention. */
export interface DocumentDisposal {
  id: string
  record: RegisterRecord
  fileName: string
  documentType: string
  clientName: string
  recordName: string
  /** How many versions went with it. */
  versions: number
  retainedUntil: string
  reason: string
  disposedByDisplayName: string
  disposedAtUtc: string
}

export function listDocumentDisposals(search: string, offset: number, limit: number) {
  return invokeQuery<{ disposals: DocumentDisposal[]; total: number }>(FN, {
    action: 'disposals',
    search: search || undefined,
    offset: String(offset),
    limit: String(limit),
  })
}

/** Destroys a file past its retention, every version with it. The reason is kept for good. */
export function disposeDocument(input: { record: RegisterRecord; documentId: string; reason: string }) {
  return invokeMutation<{ message: string }>(FN, 'dispose', input)
}

/** Keeps a file until a later day than its category said. */
export function extendRetention(input: { record: RegisterRecord; documentId: string; retainUntil: string }) {
  return invokeMutation<{ message: string }>(FN, 'extend_retention', input)
}

/** A folder on a client or an engagement. The page nests them by parent. */
export interface DocumentFolder {
  id: string
  parentId: string | null
  name: string
  /** Only the people and teams named for it see it, and what is inside. */
  restricted: boolean
  /** The files directly in it that the caller may see. */
  files: number
}

export function listDocumentFolders(record: RegisterRecord, recordId: string) {
  return invokeQuery<{ folders: DocumentFolder[] }>(FN, { action: 'folders', record, recordId }).then((r) => r.folders)
}

/** A folder with the client or engagement it is on, for the tree's search. */
export interface PlacedFolder extends Omit<DocumentFolder, 'files'> {
  record: RegisterRecord
  recordId: string
}

/** Every folder the caller may enter, on every record. */
export function listAllDocumentFolders() {
  return invokeQuery<{ folders: PlacedFolder[] }>(FN, { action: 'all_folders' }).then((r) => r.folders)
}

/** One line of a file's history. */
export interface DocumentHistoryEvent {
  id: string
  action: DocumentEvent
  /** Null when the nightly clean-up did it. */
  actorDisplayName: string | null
  detail: string | null
  atUtc: string
}

export function getDocumentHistory(record: RegisterRecord, familyId: string) {
  return invokeQuery<{ events: DocumentHistoryEvent[] }>(FN, { action: 'history', record, familyId }).then((r) => r.events)
}

/** A folder, or a file, whose access is being read or set. */
export type AccessTarget = { folderId: string } | { record: RegisterRecord; documentId: string }

/** Who may see a folder or a file. Not restricted means everyone who can see its record. */
export interface DocumentAccess {
  restricted: boolean
  people: { id: string; name: string }[]
  teams: { id: string; name: string }[]
  /** Who it is shared with: people who would otherwise only see their own files. */
  sharedPeople: { id: string; name: string }[]
  sharedTeams: { id: string; name: string }[]
  canEdit: boolean
}

export function getDocumentAccess(target: AccessTarget) {
  return invokeQuery<{ access: DocumentAccess }>(FN, { action: 'access', ...target }).then((r) => r.access)
}

/** The restriction and the sharing save apart: a part left out is unchanged. */
export function setDocumentAccess(
  input: AccessTarget & { restricted?: boolean; personIds?: string[]; teamIds?: string[]; shared?: { personIds: string[]; teamIds: string[] } },
) {
  return invokeMutation<{ message: string }>(FN, 'set_access', input)
}

/** Gives a client or engagement the folders of its template, leaving the ones it has. */
export function applyFolderTemplate(input: { record: RegisterRecord; recordId: string }) {
  return invokeMutation<{ message: string; created: number }>(FN, 'apply_folder_template', input)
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

/**
 * Into a folder, or with null onto the record itself. `to` names another
 * client or engagement to move it to; without it the file stays on its own.
 */
export function moveDocument(input: {
  record: RegisterRecord
  documentId: string
  folderId: string | null
  to?: { record: RegisterRecord; recordId: string }
}) {
  return invokeMutation<{ message: string }>(FN, 'move_document', input)
}

/** A client the caller may move files to, with its engagements they may add to. */
export interface MoveTarget {
  id: string
  name: string
  /** Whether a file can go on the client itself, not only on its engagements. */
  canFile: boolean
  engagements: { id: string; name: string }[]
}

/** Where the recycle bin's files were filed, and how many are in each place. */
export function getBinTree() {
  return invokeQuery<{
    clients: MoveTarget[]
    counts: FileCounts
    /** The categories and the people a removed file has, for the list's filters. */
    types: string[]
    removers: { id: string; name: string }[]
  }>(FN, { action: 'bin_tree' })
}

export function getMoveTargets() {
  return invokeQuery<{ targets: MoveTarget[] }>(FN, { action: 'move_targets' }).then((r) => r.targets)
}

export function getDocumentDashboard() {
  return invokeQuery<DocumentDashboard>(FN, { action: 'dashboard' })
}

