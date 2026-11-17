import { invokeMutation, invokeQuery, uploadDocument, type DocumentUploadExtra } from '@/lib/api/invoke'
import type { StoredDocument } from '@/types/entities'

const FN = 'feature_request_administration' as const

export interface FeatureRequest {
  id: string
  reference: string
  title: string
  area: string
  featureType: string
  impact: string | null
  description: string
  descriptionOriginal: string | null
  status: string
  voteCount: number
  requestedBy: string | null
  requestedByName: string | null
  createdAt: string
  /** Whether the current caller has voted for this request. */
  hasVoted: boolean
}

export interface CreateFeatureRequestInput {
  area: string
  featureType: string
  impact?: string
  /** The requester's raw words. The server stores a polished version and keeps
   *  this as the original. */
  description: string
}

export function listFeatureRequests(status?: string) {
  return invokeQuery<{ items: FeatureRequest[] }>(FN, status ? { status } : undefined).then((r) => r.items)
}

// `rewordError` is set when the server skipped rewriting the description and
// stored the raw text, so the reason can be shown.
export function createFeatureRequest(input: CreateFeatureRequestInput) {
  // `id` is the new request's, so files picked before submitting can follow it.
  return invokeMutation<{ message: string; id: string | null; reference: string; rewordError?: string }>(FN, 'create', input)
}

export function voteFeatureRequest(featureRequestId: string) {
  return invokeMutation<{ voteCount: number; hasVoted: boolean }>(FN, 'vote', { featureRequestId })
}

export function unvoteFeatureRequest(featureRequestId: string) {
  return invokeMutation<{ voteCount: number; hasVoted: boolean }>(FN, 'unvote', { featureRequestId })
}

export function setFeatureRequestStatus(featureRequestId: string, status: string) {
  return invokeMutation<{ message: string }>(FN, 'set_status', { featureRequestId, status })
}

// Only the requester (or Feature Requests write at All) may change a request's
// attachments; anyone who can see the request can read them.
export function getFeatureRequestDocuments(featureRequestId: string) {
  return invokeQuery<{ documents: StoredDocument[] }>(FN, { action: 'documents', featureRequestId }).then(
    (r) => r.documents,
  )
}

export function getFeatureRequestDocumentUrl(documentId: string) {
  return invokeQuery<{ url: string; fileName: string }>(FN, { action: 'document_url', documentId })
}

export function uploadFeatureRequestDocument(input: { featureRequestId: string; file: File } & DocumentUploadExtra) {
  return uploadDocument(FN, 'feature-request-documents', 'featureRequestId', input.featureRequestId, input.file, {
    metadata: input.metadata,
    versionOf: input.versionOf,
  })
}
