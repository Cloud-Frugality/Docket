import { useRef, useState } from 'react'
import { notifyError } from '@/lib/notify'
import type { UseQueryResult } from '@tanstack/react-query'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { DocumentsField, type PendingDocument } from '@/components/shared/documents-field'
import { DocumentDetailsDrawer } from '@/components/shared/document-details-drawer'
import { FileApprovalPanel } from '@/components/documents/file-approval-panel'
import { FormSection } from '@/components/shared/dialog-form'
import type { DocumentUploadExtra } from '@/lib/api/invoke'
import type { DocumentMetadata, DocumentRecord } from '@/lib/document-types'
import type { useRecordDocumentActions } from '@/hooks/use-documents'
import type { StoredDocument } from '@/types/entities'
import { tr } from '@/lib/terms'

type Confirming = { kind: 'remove' | 'purge'; doc: StoredDocument }

/**
 * A record's Attachments section, wired by the caller to its own hooks. Every
 * file goes through Document Details before upload, can take new versions,
 * and Remove archives it rather than erasing it.
 *
 * With `upload` undefined the record isn't saved yet, so picked files wait in
 * `pending` until the save returns an id. `data-documents` lets a drawer's
 * blanket 38px button rule skip the drop zone and row icons.
 */
export function RecordDocuments({
  record,
  recordId,
  documents,
  pending,
  onPendingChange,
  upload,
  uploading,
  getUrl,
  remove,
  actions,
  noun,
  readOnly = false,
  section = true,
}: {
  record: DocumentRecord
  /** The saved record, which decides the document categories on offer. */
  recordId?: string | null
  documents: UseQueryResult<StoredDocument[]>
  pending: PendingDocument[]
  onPendingChange: (files: PendingDocument[]) => void
  upload?: (file: File, extra: DocumentUploadExtra) => Promise<unknown>
  uploading: boolean
  getUrl: (documentId: string) => Promise<{ url: string }>
  /** Leave out where Remove can never be live: only pending files, or read-only. */
  remove?: { mutateAsync: (documentId: string) => Promise<unknown>; isPending: boolean }
  /** Edit details, restore, erase. Absent where nothing may change. */
  actions?: ReturnType<typeof useRecordDocumentActions>
  /** How the record is named in the prompts, e.g. "client". */
  noun: string
  readOnly?: boolean
  /** Draw the Attachments rule. Off where the drawer already heads the section. */
  section?: boolean
}) {
  // What the details drawer is open on: files being added, a new version, or
  // a stored file.
  const [adding, setAdding] = useState<File[] | null>(null)
  const [versioning, setVersioning] = useState<{ doc: StoredDocument; file: File } | null>(null)
  const [detailsFor, setDetailsFor] = useState<StoredDocument | null>(null)
  const [saving, setSaving] = useState(false)
  // The ref keeps the dialog's words on screen while it fades.
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const lastConfirming = useRef<Confirming | null>(null)
  if (confirming) lastConfirming.current = confirming
  const shown = confirming ?? lastConfirming.current

  // The drawer stays mounted through its close animation on the last thing
  // it showed, so it does not blank out as it slides away.
  const lastDrawer = useRef<{ files?: File[]; replaces?: StoredDocument; document?: StoredDocument }>({})
  const drawerOpen = !!adding || !!versioning || !!detailsFor
  if (adding) lastDrawer.current = { files: adding }
  else if (versioning) lastDrawer.current = { files: [versioning.file], replaces: versioning.doc }
  else if (detailsFor) lastDrawer.current = { document: detailsFor }
  const drawer = lastDrawer.current

  const all = documents.data ?? []
  const hasFiles = all.length > 0 || pending.length > 0
  if (readOnly && !documents.isLoading && !hasFiles) return null

  function closeDrawer() {
    setAdding(null)
    setVersioning(null)
    setDetailsFor(null)
  }

  async function download(documentId: string) {
    try {
      // A signed URL, good for a minute: the bucket is private.
      const { url } = await getUrl(documentId)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to open that document.')
    }
  }

  async function submitDetails(metadata: DocumentMetadata[]) {
    setSaving(true)
    try {
      if (adding) {
        if (upload) {
          // allSettled so each upload finishes on its own and the hook reports each failure.
          await Promise.allSettled(adding.map((file, i) => upload(file, { metadata: metadata[i] })))
        } else {
          onPendingChange([...pending, ...adding.map((file, i) => ({ file, metadata: metadata[i] }))])
        }
      } else if (versioning && upload) {
        await upload(versioning.file, { metadata: metadata[0], versionOf: versioning.doc.id })
      } else if (detailsFor && actions) {
        await actions.update.mutateAsync({ documentId: detailsFor.id, metadata: metadata[0] })
      }
      closeDrawer()
    } catch {
      // The hooks report the reason in place; the drawer stays open on it.
    } finally {
      setSaving(false)
    }
  }

  // Every version of the file the drawer is open on, newest first.
  const versions = drawer.document
    ? all
        .filter((d) => d.familyId === drawer.document!.familyId)
        .sort((a, b) => b.version - a.version)
        .map((d) => ({
          id: d.id,
          version: d.version,
          fileName: d.fileName,
          status: d.status,
          uploadedByDisplayName: d.uploadedByDisplayName,
          createdAtUtc: d.createdAtUtc,
          removed: !!d.archivedAtUtc,
        }))
    : undefined

  return (
    <>
      {section && <FormSection label="Attachments" />}
      <div className="col-span-2" data-documents>
        <DocumentsField
          documents={all}
          // isLoading, not isPending: the query is gated on there being a
          // record, and a disabled query stays pending forever.
          loading={documents.isLoading}
          pending={pending}
          onRemovePending={(index) => onPendingChange(pending.filter((_, at) => at !== index))}
          onFilesChosen={setAdding}
          // No new versions until the record exists.
          onNewVersionChosen={upload ? (doc, file) => setVersioning({ doc, file }) : undefined}
          onDetails={setDetailsFor}
          onDownload={download}
          onRemove={remove ? (doc) => setConfirming({ kind: 'remove', doc }) : undefined}
          onRestore={
            actions
              ? (doc) =>
                  actions.restore.mutate(doc.id)
              : undefined
          }
          onPurge={actions ? (doc) => setConfirming({ kind: 'purge', doc }) : undefined}
          uploading={uploading}
          readOnly={readOnly}
        />
      </div>

      <DocumentDetailsDrawer
        open={drawerOpen}
        onOpenChange={(next) => !next && closeDrawer()}
        record={record}
        recordId={recordId}
        files={drawer.files}
        replaces={drawer.replaces ?? null}
        document={drawer.document ?? null}
        // Changing details needs the update action and a writable record.
        readOnly={!!drawer.document && (readOnly || !actions)}
        // A feature request's attachments are not approved or retained.
        approval={drawer.document && record !== 'feature_request' ? <FileApprovalPanel record={record} documentId={drawer.document.id} /> : undefined}
        versions={versions}
        onDownloadVersion={download}
        saving={saving}
        onSubmit={submitDetails}
      />

      <ConfirmDialog
        open={!!confirming}
        onOpenChange={(next) => !next && setConfirming(null)}
        title={shown?.kind === 'purge' ? 'Delete for Good' : 'Remove'}
        message={
          !shown
            ? ''
            : shown.kind === 'purge'
              ? `Delete "${shown.doc.fileName}" for good? The file cannot be recovered afterwards.`
              : `Remove "${shown.doc.fileName}" from this ${tr(noun)}? It moves to Show Removed, where it can be restored.`
        }
        confirmLabel={shown?.kind === 'purge' ? 'Delete' : 'Remove'}
        pending={(shown?.kind === 'purge' ? actions?.purge.isPending : remove?.isPending) ?? false}
        onConfirm={async () => {
          if (!confirming) return
          try {
            if (confirming.kind === 'purge') await actions?.purge.mutateAsync(confirming.doc.id)
            else await remove?.mutateAsync(confirming.doc.id)
            setConfirming(null)
          } catch {
            // Reported in place by the hook.
          }
        }}
      />
    </>
  )
}
