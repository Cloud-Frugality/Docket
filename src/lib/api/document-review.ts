import { invokeMutation, invokeQuery } from '@/lib/api/invoke'
import type { ApprovalDecision, ApprovalStep, RevisionRequestStatus, RevisionStatus } from '@/lib/constants'

const FN = 'document_review_administration' as const

/** An instruction for the AI, on one section or (sectionId null) the whole document. */
export interface RevisionRequest {
  id: string
  sectionId: string | null
  instruction: string
  status: RevisionRequestStatus
  /** Why it failed, or a note on the sections it couldn't help with. */
  error: string | null
  createdBy: string | null
  createdByDisplayName: string
  createdAtUtc: string
}

/** One section's proposed change, with the text either side of it. */
export interface Revision {
  id: string
  sectionId: string
  requestIds: string[]
  instruction: string
  originalText: string
  proposedText: string
  finalText: string | null
  status: RevisionStatus
  createdAtUtc: string
  resolvedByDisplayName: string
  resolvedAtUtc: string | null
  model: string
}

export interface UnlockRequest {
  id: string
  sectionId: string
  reason: string
  status: 'pending' | 'approved' | 'declined'
  requestedBy: string | null
  requestedByDisplayName: string
  requestedAtUtc: string
  decidedByDisplayName: string
  decidedAtUtc: string | null
}

/** One approval step, waiting or decided. */
export interface Approval {
  id: string
  step: ApprovalStep
  decision: ApprovalDecision | 'pending'
  comment: string
  decidedByDisplayName: string
  /** Whom a delegate decided for; '' when they decided for themselves. */
  actingForDisplayName: string
  decidedAtUtc: string | null
  createdAtUtc: string
}

/** The step waiting now, from the caller's side. */
export interface OpenApproval {
  id: string
  step: ApprovalStep
  canDecide: boolean
  /** Why the caller can't decide it. */
  reason: string | null
  /** Set when the caller decides as someone's delegate. */
  actingForDisplayName: string | null
  /** The document's total, in its own currency. */
  value: number
}

export interface DocumentReview {
  /** The caller is the author or a team admin, and it's still a draft. */
  canEdit: boolean
  canDecideUnlock: boolean
  aiConfigured: boolean
  requests: RevisionRequest[]
  revisions: Revision[]
  unlockRequests: UnlockRequest[]
  approval: OpenApproval | null
  /** Every step so far, oldest first. */
  approvals: Approval[]
}

type Message = { message: string }

export function getDocumentReview(documentId: string) {
  return invokeQuery<DocumentReview>(FN, { documentId })
}

export function addRevisionRequest(input: { documentId: string; sectionId: string | null; instruction: string }) {
  return invokeMutation<Message>(FN, 'add_request', input)
}

export function deleteRevisionRequest(requestId: string) {
  return invokeMutation<Message>(FN, 'delete_request', { requestId })
}

export function retryRevisionRequest(requestId: string) {
  return invokeMutation<Message>(FN, 'retry_request', { requestId })
}

export function processRevisionRequests(documentId: string) {
  return invokeMutation<Message & { proposed: number; failed: number }>(FN, 'process', { documentId })
}

export function acceptRevision(revisionId: string) {
  return invokeMutation<Message>(FN, 'accept', { revisionId })
}

export function rejectRevision(revisionId: string) {
  return invokeMutation<Message>(FN, 'reject', { revisionId })
}

export function editRevision(revisionId: string, text: string) {
  return invokeMutation<Message>(FN, 'edit_revision', { revisionId, text })
}

export function regenerateRevision(revisionId: string, note: string) {
  return invokeMutation<Message>(FN, 'regenerate', { revisionId, note })
}

/** `expectedText` is what the editor started from, so a clash is refused. */
export function editSection(sectionId: string, text: string, expectedText: string) {
  return invokeMutation<Message>(FN, 'edit_section', { sectionId, text, expectedText })
}

export function setSectionIncluded(sectionId: string, included: boolean) {
  return invokeMutation<Message>(FN, 'set_included', { sectionId, included })
}

export function requestUnlock(sectionId: string, reason: string) {
  return invokeMutation<Message>(FN, 'request_unlock', { sectionId, reason })
}

export function decideUnlock(requestId: string, approve: boolean) {
  return invokeMutation<Message>(FN, 'decide_unlock', { requestId, approve })
}

export function decideApproval(input: { approvalId: string; decision: ApprovalDecision; comment: string }) {
  return invokeMutation<Message & { status: string }>(FN, 'decide_approval', input)
}

export function submitDocument(documentId: string) {
  return invokeMutation<Message>(FN, 'submit', { documentId })
}
