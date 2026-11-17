import { RecordDocuments } from '@/components/shared/record-documents'
import type { PendingDocument } from '@/components/shared/documents-field'
import { QK } from '@/lib/query-keys'
import { useRecordDocumentActions } from '@/hooks/use-documents'
import { getClientDocumentUrl } from '@/lib/api/clients'
import { useClientDocuments, useDeleteClientDocument, useUploadClientDocument } from '@/hooks/use-clients'

/**
 * A client's paperwork: MSAs, NDAs and the like. `clientId` null
 * means the client is not saved yet; what is picked is held and uploaded once
 * the save returns an id.
 */
export function ClientDocuments({
  clientId,
  pending,
  onPendingChange,
  readOnly,
}: {
  clientId: string | null
  pending: PendingDocument[]
  onPendingChange: (files: PendingDocument[]) => void
  readOnly: boolean
}) {
  const documents = useClientDocuments(clientId)
  const upload = useUploadClientDocument()
  const remove = useDeleteClientDocument(clientId)
  const actions = useRecordDocumentActions('client_administration', [QK.clientDocuments, clientId])
  return (
    <RecordDocuments
      record="client"
      recordId={clientId}
      documents={documents}
      pending={pending}
      onPendingChange={onPendingChange}
      upload={clientId ? (file, extra) => upload.mutateAsync({ clientId, file, ...extra }) : undefined}
      uploading={upload.isPending}
      getUrl={getClientDocumentUrl}
      remove={remove}
      actions={actions}
      noun="client"
      section={false}
      readOnly={readOnly}
    />
  )
}
