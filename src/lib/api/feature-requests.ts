import { invokeMutation, invokeQuery, uploadDocument, type DocumentUploadExtra } from '@/lib/api/invoke'
import type { StoredDocument } from '@/types/entities'

const FN = 'feature_request_administration' as const

export interface CreateFeatureRequestInput {
  area: string
  featureType: string
  impact?: string
  /** The requester's own words. */
  description: string
}

// `rewordError` is set when the server skipped rewriting the description and
// stored the raw text, so the reason can be shown.
export function createFeatureRequest(input: CreateFeatureRequestInput) {
  // `id` is the new request's, so files picked before submitting can follow it.
  return invokeMutation<{ message: string; id: string | null; reference: string; rewordError?: string }>(FN, 'create', input)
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
