import { invokeMutation, invokeQuery, uploadDocument, type DocumentUploadExtra } from '@/lib/api/invoke'
import type { Client, LegalEntity, LegalEntityInput, StoredDocument } from '@/types/entities'

const FN = 'client_administration' as const

export function listClients() {
  return invokeQuery<{ clients: Client[] }>(FN).then((r) => r.clients)
}

export interface CreateClientInput {
  clientName: string
  industry: string
  countryCode: string
  shortName: string
  primaryContactName: string
  primaryContactEmail: string
}

export function createClient(input: CreateClientInput) {
  // The id comes back so a caller that opened the drawer to fill a picker can
  // select what it just made, rather than matching on the name afterwards.
  return invokeMutation<{ message: string; id: string | null }>(FN, 'create', input)
}

export function updateClient(clientId: string, input: CreateClientInput) {
  return invokeMutation<{ message: string }>(FN, 'update', { clientId, ...input })
}

/** An archived client leaves every list; its documents stay. */
export function setClientArchived(clientId: string, archived: boolean) {
  return invokeMutation<{ message: string }>(FN, 'set_archived', { clientId, archived })
}

export function deleteClient(clientId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete', { clientId })
}

/** The companies in the client's group a contract can be with. */
export function listClientEntities(clientId: string) {
  return invokeQuery<{ entities: LegalEntity[] }>(FN, { action: 'entities', clientId }).then((r) => r.entities)
}

export function saveClientEntity(clientId: string, input: LegalEntityInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'save_entity', { clientId, ...input })
}

// The client's paperwork, the same flow as engagement documents.
export function getClientDocuments(clientId: string) {
  return invokeQuery<{ documents: StoredDocument[] }>(FN, { action: 'documents', clientId }).then((r) => r.documents)
}

export function getClientDocumentUrl(documentId: string) {
  return invokeQuery<{ url: string; fileName: string }>(FN, { action: 'document_url', documentId })
}

export function uploadClientDocument(input: { clientId: string; file: File } & DocumentUploadExtra) {
  return uploadDocument(FN, 'client-documents', 'clientId', input.clientId, input.file, {
    metadata: input.metadata,
    versionOf: input.versionOf,
    folderId: input.folderId,
  })
}

export function deleteClientDocument(documentId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_document', { documentId })
}
