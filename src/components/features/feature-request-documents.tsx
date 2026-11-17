import { RecordDocuments } from '@/components/shared/record-documents'
import type { PendingDocument } from '@/components/shared/documents-field'
import { getFeatureRequestDocumentUrl } from '@/lib/api/feature-requests'
import { useFeatureRequestDocuments } from '@/hooks/use-feature-requests'

const NO_PENDING: PendingDocument[] = []

/**
 * A feature request's attachments. Two uses: the Request a
 * Feature drawer, where the request does not exist yet and picked files are
 * held as `pending` until the create returns its id, and the Roadmap's
 * read-only detail, which lists the files for download.
 */
export function FeatureRequestDocuments(
  props:
    | { featureRequestId: null; pending: PendingDocument[]; onPendingChange: (files: PendingDocument[]) => void }
    | { featureRequestId: string },
) {
  const documents = useFeatureRequestDocuments(props.featureRequestId)
  const drafting = props.featureRequestId === null
  return (
    <RecordDocuments
      record="feature_request"
      documents={documents}
      pending={drafting ? props.pending : NO_PENDING}
      onPendingChange={drafting ? props.onPendingChange : () => {}}
      uploading={false}
      getUrl={getFeatureRequestDocumentUrl}
      noun="feature request"
      readOnly={!drafting}
    />
  )
}
