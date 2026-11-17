import { RecordDocuments } from '@/components/shared/record-documents'
import type { PendingDocument } from '@/components/shared/documents-field'
import { getEngagementDocumentUrl } from '@/lib/api/engagements'
import { QK } from '@/lib/query-keys'
import { useRecordDocumentActions } from '@/hooks/use-documents'
import { useDeleteEngagementDocument, useEngagementDocuments, useUploadEngagementDocument } from '@/hooks/use-engagements'

/**
 * An engagement's paperwork: RFPs, contracts, purchase orders, change orders.
 * `engagementId` null means the engagement is not saved yet; what is dropped
 * is held, with its details, and uploaded once the save returns an id.
 */
export function EngagementDocuments({
  engagementId,
  pending,
  onPendingChange,
  readOnly = false,
}: {
  engagementId: string | null
  /** Files chosen before the engagement exists, waiting on its id. */
  pending: PendingDocument[]
  onPendingChange: (files: PendingDocument[]) => void
  /** Outside the owning team, or under an archived client: files download,
   *  nothing is added or removed. */
  readOnly?: boolean
}) {
  const documents = useEngagementDocuments(engagementId)
  const remove = useDeleteEngagementDocument(engagementId)
  const upload = useUploadEngagementDocument()
  const actions = useRecordDocumentActions('engagement_administration', [QK.engagementDocuments, engagementId])
  return (
    // No caption: the drawer's Attachments rule heads it.
    <RecordDocuments
      record="engagement"
      recordId={engagementId}
      documents={documents}
      pending={pending}
      onPendingChange={onPendingChange}
      upload={engagementId ? (file, extra) => upload.mutateAsync({ engagementId, file, ...extra }) : undefined}
      uploading={upload.isPending}
      getUrl={getEngagementDocumentUrl}
      remove={remove}
      actions={actions}
      noun="engagement"
      section={false}
      readOnly={readOnly}
    />
  )
}
