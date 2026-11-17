import { useMemo, useRef, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { Download, FilePlus, FileText, FileUp, TextCursorInput, RotateCcw, Trash2, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { DocumentStatusChip } from '@/components/shared/document-status-chip'
import { formatInstantDate } from '@/lib/format'
import type { DocumentMetadata } from '@/lib/document-types'
import type { StoredDocument } from '@/types/entities'

// Mirrors supabase/functions/_shared/documents.ts, which is the one that
// counts. This copy just saves a round trip to be told no.
export const ACCEPTED_DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024

/** Strips the `data:<type>;base64,` prefix, since the edge functions want the payload only. */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Keeps the files that are allowed and reports why the others were refused.
 * Exported so a caller with its own picker refuses the same things.
 */
export function acceptDocuments(candidates: FileList | null): File[] {
  if (!candidates) return []
  const taken: File[] = []
  for (const file of Array.from(candidates)) {
    if (!ACCEPTED_DOCUMENT_TYPES.includes(file.type)) {
      notifyError(`${file.name} is not a supported file type.`)
      continue
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      notifyError(`${file.name} is over the 20MB limit.`)
      continue
    }
    taken.push(file)
  }
  return taken
}

/** A file picked before its record exists, waiting on the record's id. */
export interface PendingDocument {
  file: File
  metadata: DocumentMetadata
}

const ICON_BUTTON = 'inline-flex size-7 cursor-pointer items-center justify-center rounded-badge text-muted-foreground'

/**
 * The attachment table for any record that carries files. It shows the latest
 * live version of each file. Older versions are in the file's details and
 * removed files under Show Removed. Leave a handler out to drop its control.
 */
export function DocumentsField({
  documents,
  loading,
  pending,
  onRemovePending,
  onFilesChosen,
  onNewVersionChosen,
  onDetails,
  onDownload,
  onRemove,
  onRestore,
  onPurge,
  uploading = false,
  readOnly = false,
  className,
}: {
  /** Every file on the record, removed ones included. */
  documents: StoredDocument[]
  /** Hides the whole section, drop zone included, while the list loads. */
  loading?: boolean
  pending: PendingDocument[]
  onRemovePending: (index: number) => void
  /** Accepted files from the drop zone. The caller asks for their details. */
  onFilesChosen: (files: File[]) => void
  onNewVersionChosen?: (doc: StoredDocument, file: File) => void
  onDetails: (doc: StoredDocument) => void
  onDownload: (documentId: string) => Promise<void>
  onRemove?: (doc: StoredDocument) => void
  onRestore?: (doc: StoredDocument) => void
  onPurge?: (doc: StoredDocument) => void
  uploading?: boolean
  readOnly?: boolean
  className?: string
}) {
  const [downloading, setDownloading] = useState<string | null>(null)
  const [showRemoved, setShowRemoved] = useState(false)
  // One hidden picker for every row's New Version, aimed at the row clicked.
  const versionInput = useRef<HTMLInputElement>(null)
  const versionTarget = useRef<StoredDocument | null>(null)

  // The newest live version of each family is the row; the rest are history.
  const { latest, versionsOf, removed } = useMemo(() => {
    const live = documents.filter((d) => !d.archivedAtUtc)
    const byFamily = new Map<string, StoredDocument[]>()
    for (const doc of live) byFamily.set(doc.familyId, [...(byFamily.get(doc.familyId) ?? []), doc])
    const top = [...byFamily.values()]
      .map((family) => family.reduce((a, b) => (b.version > a.version ? b : a)))
      .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))
    return {
      latest: top,
      versionsOf: (familyId: string) => byFamily.get(familyId)?.length ?? 1,
      removed: documents.filter((d) => !!d.archivedAtUtc),
    }
  }, [documents])

  function accept(candidates: FileList | null) {
    const taken = acceptDocuments(candidates)
    if (taken.length > 0) onFilesChosen(taken)
  }

  async function download(documentId: string) {
    setDownloading(documentId)
    try {
      await onDownload(documentId)
    } finally {
      setDownloading(null)
    }
  }

  const hasRows = latest.length > 0 || pending.length > 0

  // The whole section waits, drop zone included, so nobody uploads a second
  // copy of a file that's about to appear.
  if (loading) {
    return (
      <div className={cn('flex items-center justify-center py-6', className)}>
        <Spinner />
      </div>
    )
  }

  const getButton = (doc: StoredDocument) => (
    <button
      type="button"
      onClick={() => void download(doc.id)}
      aria-label={`Download ${doc.fileName}`}
      title="Download"
      className={cn(ICON_BUTTON, 'hover:text-foreground')}
    >
      {downloading === doc.id ? <Spinner /> : <Download size={16} strokeWidth={1.5} />}
    </button>
  )

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* Above the list, so it stays put as files are added. */}
      {!readOnly && (
        <DropZone
          title="Add a file"
          hint="Click to choose a file, or drag files here. PDF, Word or Excel, up to 20MB each."
          accept={ACCEPTED_DOCUMENT_TYPES.join(',')}
          multiple
          busy={uploading}
          onFiles={accept}
        />
      )}
      <input
        ref={versionInput}
        type="file"
        accept={ACCEPTED_DOCUMENT_TYPES.join(',')}
        className="hidden"
        onChange={(e) => {
          const [file] = acceptDocuments(e.target.files)
          const target = versionTarget.current
          e.target.value = ''
          if (file && target) onNewVersionChosen?.(target, file)
        }}
      />
      {hasRows && (
        <div className="scrollbar-slim overflow-x-auto rounded-card border border-border">
          {/* table-fixed so a long file name truncates instead of widening its column. */}
          <table className="w-full table-fixed border-separate border-spacing-0 text-left">
            <thead>
              <tr>
                <th className={TABLE_TH}>File Name</th>
                <th className={cn(TABLE_TH, 'w-[124px]')}>Type</th>
                <th className={cn(TABLE_TH, 'w-[80px]')}>Status</th>
                <th className={cn(TABLE_TH, 'w-[96px]')}>Uploaded</th>
                <th className={cn(TABLE_TH, readOnly ? 'w-[72px]' : 'w-[128px]', 'px-1 text-center')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {latest.map((doc) => (
                <tr key={doc.id} className={cn(TABLE_TR, 'h-row')}>
                  <td className={TABLE_TD}>
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                      <FileName name={doc.fileName} />
                      {versionsOf(doc.familyId) > 1 && (
                        <span className="shrink-0 rounded-pill bg-surface-raised px-1.5 text-helper text-muted-foreground tabular-nums">
                          v{doc.version}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={TABLE_TD}>
                    <span className="block truncate" title={doc.documentType}>
                      {doc.documentType}
                    </span>
                  </td>
                  <td className={TABLE_TD}>
                    <DocumentStatusChip status={doc.status} />
                  </td>
                  <td className={TABLE_TD}>{formatInstantDate(doc.createdAtUtc)}</td>
                  <td className={cn(TABLE_TD, 'px-1')}>
                    <span className="flex items-center justify-center">
                      {getButton(doc)}
                      <button
                        type="button"
                        onClick={() => onDetails(doc)}
                        aria-label={`Details of ${doc.fileName}`}
                        title="Details"
                        className={cn(ICON_BUTTON, 'hover:text-foreground')}
                      >
                        <TextCursorInput size={16} strokeWidth={1.5} />
                      </button>
                      {!readOnly && onNewVersionChosen && (
                        <button
                          type="button"
                          onClick={() => {
                            versionTarget.current = doc
                            versionInput.current?.click()
                          }}
                          aria-label={`Upload a new version of ${doc.fileName}`}
                          title="Upload New Version"
                          className={cn(ICON_BUTTON, 'hover:text-foreground')}
                        >
                          <FileUp size={16} strokeWidth={1.5} />
                        </button>
                      )}
                      {!readOnly && onRemove && (
                        // Greyed rather than hidden, with the reason in the title.
                        <button
                          type="button"
                          disabled={!doc.canRemove}
                          onClick={() => onRemove(doc)}
                          aria-label={`Remove ${doc.fileName}`}
                          title={doc.canRemove ? 'Remove' : (doc.removeRefusal ?? 'You cannot remove this file.')}
                          className={cn(ICON_BUTTON, 'hover:text-error disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted-foreground')}
                        >
                          <Trash2 size={16} strokeWidth={1.5} />
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}

              {/* Not uploaded until the record is saved and has an id. Same row
                  shape, so the list doesn't jump when they land. */}
              {pending.map((item, i) => (
                <tr key={`${item.file.name}-${i}`} className={cn(TABLE_TR, 'h-row text-muted-foreground')}>
                  <td className={TABLE_TD}>
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                      <FileName name={item.file.name} />
                    </span>
                  </td>
                  <td className={TABLE_TD}>
                    <span className="block truncate">{item.metadata.documentType}</span>
                  </td>
                  <td className={TABLE_TD}>
                    <DocumentStatusChip status={item.metadata.status} />
                  </td>
                  <td className={TABLE_TD}>On save</td>
                  <td className={cn(TABLE_TD, 'px-1')}>
                    <span className="flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => onRemovePending(i)}
                        aria-label={`Remove ${item.file.name}`}
                        title="Remove"
                        className={cn(ICON_BUTTON, 'hover:text-error')}
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {removed.length > 0 && (
        <button
          type="button"
          onClick={() => setShowRemoved((v) => !v)}
          className="self-start cursor-pointer text-helper text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          {showRemoved ? 'Hide Removed' : `Show Removed (${removed.length})`}
        </button>
      )}
      {showRemoved && removed.length > 0 && (
        <div className="scrollbar-slim overflow-x-auto rounded-card border border-border">
          <table className="w-full table-fixed border-separate border-spacing-0 text-left">
            <thead>
              <tr>
                <th className={TABLE_TH}>Removed File</th>
                <th className={cn(TABLE_TH, 'w-[124px]')}>Type</th>
                <th className={cn(TABLE_TH, 'w-[96px]')}>Removed</th>
                <th className={cn(TABLE_TH, 'w-[104px] px-1 text-center')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {removed.map((doc) => (
                <tr key={doc.id} className={cn(TABLE_TR, 'h-row text-muted-foreground')}>
                  <td className={TABLE_TD}>
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText size={14} strokeWidth={1.5} className="shrink-0" />
                      <FileName name={`${doc.fileName}${doc.version > 1 ? ` (v${doc.version})` : ''}`} />
                    </span>
                  </td>
                  <td className={TABLE_TD}>
                    <span className="block truncate">{doc.documentType}</span>
                  </td>
                  <td className={TABLE_TD}>{formatInstantDate(doc.archivedAtUtc)}</td>
                  <td className={cn(TABLE_TD, 'px-1')}>
                    <span className="flex items-center justify-center">
                      {getButton(doc)}
                      {onRestore && (
                        <button
                          type="button"
                          disabled={!doc.canManageRemoved}
                          onClick={() => onRestore(doc)}
                          aria-label={`Restore ${doc.fileName}`}
                          title={doc.canManageRemoved ? 'Restore' : 'Only someone who can manage documents can restore this file.'}
                          className={cn(ICON_BUTTON, 'hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50')}
                        >
                          <RotateCcw size={16} strokeWidth={1.5} />
                        </button>
                      )}
                      {onPurge && (
                        <button
                          type="button"
                          disabled={!doc.canManageRemoved}
                          onClick={() => onPurge(doc)}
                          aria-label={`Delete ${doc.fileName} for good`}
                          title={doc.canManageRemoved ? 'Delete for Good' : 'Only someone who can manage documents can delete this file.'}
                          className={cn(ICON_BUTTON, 'hover:text-error disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted-foreground')}
                        >
                          <Trash2 size={16} strokeWidth={1.5} />
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/**
 * A file name that truncates, with a tooltip only when it was actually cut
 * short. Measured on hover, since the width is only known once laid out.
 */
function FileName({ name }: { name: string }) {
  const [cut, setCut] = useState(false)
  return (
    <Tooltip open={cut ? undefined : false}>
      <TooltipTrigger asChild>
        <span
          className="block min-w-0 truncate"
          onPointerEnter={(e) => setCut(e.currentTarget.scrollWidth > e.currentTarget.clientWidth)}
        >
          {name}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{name}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The app's upload box. Click or drop anywhere on it. Blue rather than amber,
 * since amber means a warning. Every upload in the app uses this one.
 */
export function DropZone({
  title,
  hint,
  accept,
  multiple = false,
  busy = false,
  icon: Icon = FilePlus,
  onFiles,
}: {
  title: string
  hint: string
  /** The file input's accept list. */
  accept: string
  multiple?: boolean
  /** Shows a spinner in place of the icon and refuses new picks. */
  busy?: boolean
  icon?: LucideIcon
  onFiles: (files: FileList | null) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        className="hidden"
        onChange={(e) => {
          onFiles(e.target.files)
          // Clear it, so picking the same file twice in a row still fires.
          e.target.value = ''
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          onFiles(e.dataTransfer.files)
        }}
        className={cn(
          'flex cursor-pointer items-center gap-3 rounded-badge border-l-2 border-primary px-4 py-4 text-left transition-colors mb-1',
          dragging ? 'bg-primary/20' : 'bg-primary/10 hover:bg-primary/15',
        )}
      >
        {busy ? <Spinner /> : <Icon size={20} strokeWidth={1.5} className="shrink-0 text-primary" />}
        <div className="min-w-0 flex-1">
          <div className="text-label text-foreground">{title}</div>
          <div className="text-helper text-muted-foreground">{hint}</div>
        </div>
      </button>
    </>
  )
}
