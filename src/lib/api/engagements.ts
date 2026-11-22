import { invokeMutation, invokeQuery, uploadDocument, type DocumentUploadExtra } from '@/lib/api/invoke'
import type { Engagement, StoredDocument } from '@/types/entities'

const FN = 'engagement_administration' as const

/** One client's engagements, or every client's when `clientId` is null. */
export function listEngagements(clientId: string | null) {
  return invokeQuery<{ engagements: Engagement[] }>(FN, clientId ? { clientId } : {}).then((r) => r.engagements)
}

// Bytes live in a private bucket; a download is a short-lived signed URL the
// function mints on request.
type EngagementDocument = StoredDocument

export function getEngagementDocuments(engagementId: string) {
  return invokeQuery<{ documents: EngagementDocument[] }>(FN, { action: 'documents', engagementId }).then(
    (r) => r.documents,
  )
}

export function getEngagementDocumentUrl(documentId: string) {
  return invokeQuery<{ url: string; fileName: string }>(FN, { action: 'document_url', documentId })
}

/** Uploads over a signed URL, so the bytes never pass through the function. */
export function uploadEngagementDocument(input: { engagementId: string; file: File } & DocumentUploadExtra) {
  return uploadDocument(FN, 'engagement-documents', 'engagementId', input.engagementId, input.file, {
    metadata: input.metadata,
    versionOf: input.versionOf,
    folderId: input.folderId,
  })
}

export function deleteEngagementDocument(documentId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_document', { documentId })
}

export interface CreateEngagementInput {
  clientId: string
  engagementName: string
  engagementTypeId: string
  teamId: string
  status?: string
  startDate: string
  endDate: string
  countryCode: string
  reference: string
  description: string
  /** '' for the default on either side. */
  ourEntityId: string
  clientEntityId: string
}

export function createEngagement(input: CreateEngagementInput) {
  return invokeMutation<{ message: string; engagementId?: string }>(FN, 'create', input)
}

export function updateEngagement(engagementId: string, input: CreateEngagementInput) {
  return invokeMutation<{ message: string }>(FN, 'update', { engagementId, ...input })
}


export function deleteEngagement(engagementId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete', { engagementId })
}
