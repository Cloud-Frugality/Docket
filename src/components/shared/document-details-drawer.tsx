import { useId, useState, type ReactNode } from 'react'
import { Download, FileText, History, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { SectionMenu } from '@/components/shared/section-menu'
import { PanelHeading } from '@/components/settings/panel-heading'
import { DateField } from '@/components/shared/date-fields'
import { FilterField } from '@/components/shared/filter-drawer'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FormSection,
  NO_AUTOFILL,
  ReadOnlyValue,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { DocumentStatusChip } from '@/components/shared/document-status-chip'
import { formatDateTime } from '@/lib/format'
import { useDocumentTypes } from '@/hooks/use-teams'
import {
  DOCUMENT_STATUSES,
  FEATURE_REQUEST_DOCUMENT_TYPES,
  MAX_DOCUMENT_NOTE,
  MAX_DOCUMENT_REFERENCE,
  type DocumentMetadata,
  type DocumentRecord,
  type DocumentStatus,
} from '@/lib/document-types'

/** The stored file this drawer shows or edits, as a record's rows and the Documents page both have it. */
export interface DetailsDocument {
  fileName: string
  uploadedByDisplayName: string
  createdAtUtc: string
  version: number
  documentType: string
  status: DocumentStatus
  reference: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
  note: string | null
}

/** One row of a file's version history. */
export interface DocumentVersionRow {
  id: string
  version: number
  fileName: string
  status: DocumentStatus
  uploadedByDisplayName: string
  createdAtUtc: string
  removed: boolean
}

const STATUS_OPTIONS = DOCUMENT_STATUSES.map((s) => ({ value: s, label: s }))

// A stored file's sections, down the drawer's left.
const SECTIONS = [
  { key: 'details', label: 'Details', icon: FileText, hint: 'What this file is, where it stands, and the dates it covers.' },
  { key: 'approval', label: 'Approval', icon: ShieldCheck, hint: 'Who approves this file, any hold on it and how long it is kept.' },
  { key: 'versions', label: 'Versions', icon: History, hint: 'Every version of this file, newest first.' },
] as const
export type DocumentSection = (typeof SECTIONS)[number]['key']

function metadataOf(doc: Pick<DetailsDocument, 'documentType' | 'status' | 'reference' | 'effectiveFrom' | 'effectiveTo' | 'note'>) {
  return {
    status: doc.status,
    reference: doc.reference ?? '',
    effectiveFrom: doc.effectiveFrom ?? '',
    effectiveTo: doc.effectiveTo ?? '',
    note: doc.note ?? '',
  }
}

/**
 * Document Details: one drawer for adding files, adding a new version (seeded
 * from the file it replaces) and viewing or editing an existing file, so the
 * fields never differ between them. The reference and effective dates only
 * appear for binding documents like contracts, so a CV stays quick. A stored
 * file opens wide, in sections; adding files stays one narrow form.
 */
export function DocumentDetailsDrawer({
  open,
  onOpenChange,
  record,
  recordId,
  files,
  replaces,
  document,
  readOnly = false,
  section = 'details',
  context,
  approval,
  versions,
  onDownload,
  onDownloadVersion,
  saving,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  record: DocumentRecord
  /** The client or engagement the file is on; absent while it isn't saved yet. */
  recordId?: string | null
  files?: File[]
  replaces?: DetailsDocument | null
  document?: DetailsDocument | null
  readOnly?: boolean
  /** The section a stored file opens on. */
  section?: DocumentSection
  /** Whose file this is, shown above the details. */
  context?: ReactNode
  /** A stored file's approval, hold and retention, shown under its details. */
  approval?: ReactNode
  /** Every version, newest first. Shown when there's more than one. */
  versions?: DocumentVersionRow[]
  /** Downloads the file on show. With it, the footer has a Download button. */
  onDownload?: () => Promise<void>
  onDownloadVersion?: (id: string) => Promise<void>
  saving: boolean
  /** One metadata per file being added, or one for an existing file. */
  onSubmit: (metadata: DocumentMetadata[]) => Promise<void>
}) {
  const adding = !!files && files.length > 0
  const formId = useId()

  const seed = document ?? replaces ?? null
  // A client's or engagement's file picks from the categories offered to it;
  // the type it already has stays on the list.
  const categorised = record !== 'feature_request'
  const offered = useDocumentTypes(categorised ? record : 'client', recordId ?? null, open && categorised)
  const names = categorised ? (offered.data ?? []).map((t) => t.name) : [...FEATURE_REQUEST_DOCUMENT_TYPES]
  if (seed && !names.includes(seed.documentType)) names.push(seed.documentType)
  const typeOptions = names.map((t) => ({ value: t, label: t }))
  const isBindingType = (type: string) => (offered.data ?? []).some((t) => t.name === type && t.binding)
  const [types, setTypes] = useState<string[]>([])
  const [form, setForm] = useState({ status: 'Final' as DocumentStatus, reference: '', effectiveFrom: '', effectiveTo: '', note: '' })
  const [attempted, setAttempted] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)

  // The sections this file has; one that goes away falls back to Details.
  const sections = SECTIONS.filter(
    (s) => s.key === 'details' || (s.key === 'approval' ? !!approval : !!versions && versions.length > 1),
  )
  const [picked, setPicked] = useState<DocumentSection>('details')
  const shown = sections.find((s) => s.key === picked) ?? sections[0]
  const page = shown.key
  // What the form held as it opened, to tell whether anything has changed.
  const [initial, setInitial] = useState('')
  const dirty = JSON.stringify([types, form]) !== initial

  useResetOnOpen(open, () => {
    setAttempted(false)
    setPicked(section)
    const startTypes = adding ? files!.map(() => replaces?.documentType ?? '') : [document?.documentType ?? '']
    const startForm = seed ? metadataOf(seed) : { status: 'Final' as DocumentStatus, reference: '', effectiveFrom: '', effectiveTo: '', note: '' }
    setTypes(startTypes)
    setForm(startForm)
    setInitial(JSON.stringify([startTypes, startForm]))
  })

  const binding = types.some(isBindingType)
  const datesInvalid = !!form.effectiveFrom && !!form.effectiveTo && form.effectiveTo < form.effectiveFrom

  async function submit() {
    setAttempted(true)
    // Shown inline, on the section with the field to fix.
    if (types.some((t) => !t) || datesInvalid) return setPicked('details')
    await onSubmit(
      types.map((documentType) => {
        const keepTerms = isBindingType(documentType)
        return {
          documentType,
          status: form.status,
          reference: keepTerms ? form.reference.trim() || null : null,
          effectiveFrom: keepTerms ? form.effectiveFrom || null : null,
          effectiveTo: keepTerms ? form.effectiveTo || null : null,
          note: form.note.trim() || null,
        }
      }),
    )
  }

  async function download(id: string, get = () => onDownloadVersion?.(id)) {
    setDownloading(id)
    try {
      await get()
    } finally {
      setDownloading(null)
    }
  }

  const title = readOnly ? 'Document Details' : replaces ? 'New Version' : adding ? 'Add Documents' : 'Document Details'
  const subtitle = replaces
    ? `Replaces version ${replaces.version} of ${replaces.fileName}. The earlier version is kept.`
    : adding
      ? 'Say what each file is. They upload once you continue.'
      : 'What this file is, where it stands, and the dates it covers.'
  const submitLabel = adding ? (files!.length > 1 ? `Add ${files!.length} Files` : 'Add File') : 'Save Changes'

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      subtitle={subtitle}
      // Wide for a stored file, with its section menu down the left.
      width={adding ? 520 : 820}
      // Held on a spinner until the types to pick from are in.
      loading={categorised && offered.isLoading}
      unsavedValue={readOnly ? undefined : [types, form]}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {!adding && onDownload && (
            <Button
              type="button"
              variant="outline"
              className={cn(BUTTON_CANCEL, 'mr-auto')}
              disabled={downloading === 'file'}
              onClick={() => void download('file', onDownload)}
            >
              {downloading === 'file' ? <Spinner /> : 'Download'}
            </Button>
          )}
          {readOnly || (!adding && !dirty) ? (
            // Keyed apart, or Done would be reused as Cancel and fade from blue.
            <Button key="done" type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
              Done
            </Button>
          ) : (
            <>
              <Button key="cancel" type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button key="save" type="submit" form={formId} className={BUTTON_SAVE} disabled={saving}>
                {saving ? <Spinner /> : submitLabel}
              </Button>
            </>
          )}
        </SheetFooter>
      }
    >
      <div className="flex min-h-0 flex-1">
      {!adding && <SectionMenu label="Document sections" sections={sections} section={page} onSection={setPicked} />}
      {/* The history sits outside the form because a read-only view makes the
          form inert, and version downloads still need to work there. */}
      <div className="scrollbar-slim flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
      {!adding && (
        <div className="-mb-4">
          <PanelHeading title={shown.label} hint={shown.hint} />
        </div>
      )}
      <form
        id={formId}
        inert={readOnly || undefined}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        className={cn('grid grid-cols-2 content-start gap-4 [&_input]:h-row!', readOnly && 'opacity-60', page !== 'details' && 'hidden')}
      >
        {context}

        <FormSection label={adding && files!.length > 1 ? 'Files and Types' : 'File, Type and Status'} />
        {adding ? (
          files!.map((file, i) => (
            <div key={`${file.name}-${i}`} className="col-span-2 grid grid-cols-2 gap-4">
              <FilterField label={files!.length > 1 ? `File ${i + 1}` : 'File'}>
                <ReadOnlyValue>
                  <span className="truncate" title={file.name}>
                    {file.name}
                  </span>
                </ReadOnlyValue>
              </FilterField>
              <SelectField
                label="Document Category"
                required
                placeholder="Select Category"
                value={types[i] ?? ''}
                invalid={attempted && !types[i]}
                options={typeOptions}
                contentClassName="max-h-60"
                onChange={(v) => setTypes((prev) => prev.map((t, at) => (at === i ? v : t)))}
              />
            </div>
          ))
        ) : (
          <>
            <FilterField label="File" className="col-span-2">
              <ReadOnlyValue>
                <span className="truncate" title={document?.fileName}>
                  {document?.fileName}
                </span>
              </ReadOnlyValue>
              <span className="text-helper text-muted-foreground">
                Version {document?.version ?? 1}, uploaded by {document?.uploadedByDisplayName ?? 'Unknown'} on{' '}
                {formatDateTime(document?.createdAtUtc)}.
              </span>
            </FilterField>
            <SelectField
              label="Document Category"
              required
              placeholder="Select Category"
              value={types[0] ?? ''}
              invalid={attempted && !types[0]}
              options={typeOptions}
              contentClassName="max-h-60"
              onChange={(v) => setTypes([v])}
            />
          </>
        )}
        {adding && files!.length > 1 && <FormSection label="Status and Note" />}
        <SelectField
          label="Status"
          required
          value={form.status}
          options={STATUS_OPTIONS}
          onChange={(v) => setForm((f) => ({ ...f, status: v as DocumentStatus }))}
        />
        <FilterField label="Note" className="col-span-2">
          <Textarea
            value={form.note}
            placeholder="Anything worth knowing about this file"
            maxLength={MAX_DOCUMENT_NOTE}
            className={cn(FIELD_INPUT, 'min-h-[72px]')}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
          />
        </FilterField>

        {binding && (
          <>
            <FormSection label="Reference and Dates" />
            <FilterField label="Reference" className="col-span-2" htmlFor={`${formId}-reference`}>
              <Input
                id={`${formId}-reference`}
                value={form.reference}
                placeholder="Contract or Purchase Order Number"
                autoComplete={NO_AUTOFILL}
                spellCheck={false}
                maxLength={MAX_DOCUMENT_REFERENCE}
                className={FIELD_INPUT}
                onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
              />
            </FilterField>
            <FilterField label="Effective From">
              <DateField
                id={`${formId}-from`}
                value={form.effectiveFrom}
                placeholder="Select Date"
                onChange={(v) => setForm((f) => ({ ...f, effectiveFrom: v }))}
              />
            </FilterField>
            <FilterField label="Effective To">
              <DateField
                id={`${formId}-to`}
                value={form.effectiveTo}
                placeholder="Select Date"
                invalid={attempted && datesInvalid}
                onChange={(v) => setForm((f) => ({ ...f, effectiveTo: v }))}
              />
            </FilterField>
            {attempted && datesInvalid && (
              <p className="col-span-2 text-helper text-warning">Effective To cannot be before Effective From.</p>
            )}
          </>
        )}

      </form>

        {/* Kept mounted, so a decision half typed survives a look at another section. */}
        {!adding && approval && <div className={cn('flex flex-col gap-4', page !== 'approval' && 'hidden')}>{approval}</div>}

        {/* Shown on read-only views too, since viewing history isn't an edit. */}
        {!adding && page === 'versions' && versions && (
            <div className="overflow-hidden rounded-card border border-border">
              <table className="w-full table-fixed border-separate border-spacing-0 text-left">
                <thead>
                  <tr>
                    <th className={cn(TABLE_TH, 'w-[52px]')}>Ver</th>
                    <th className={TABLE_TH}>Uploaded By</th>
                    <th className={cn(TABLE_TH, 'w-[96px]')}>Uploaded</th>
                    <th className={cn(TABLE_TH, 'w-[84px]')}>Status</th>
                    <th className={cn(TABLE_TH, 'w-[44px] px-1 text-center')}>Get</th>
                  </tr>
                </thead>
                <tbody>
                  {versions.map((v) => (
                    <tr key={v.id} className={cn(TABLE_TR, 'h-row', v.removed && 'text-muted-foreground')}>
                      <td className={TABLE_TD}>v{v.version}</td>
                      <td className={TABLE_TD}>
                        <span className="block truncate">
                          {v.uploadedByDisplayName}
                          {v.removed && ' (removed)'}
                        </span>
                      </td>
                      <td className={TABLE_TD}>{formatDateTime(v.createdAtUtc)}</td>
                      <td className={TABLE_TD}>
                        <DocumentStatusChip status={v.status} />
                      </td>
                      <td className={cn(TABLE_TD, 'px-1 text-center')}>
                        {onDownloadVersion && (
                          <button
                            type="button"
                            onClick={() => void download(v.id)}
                            aria-label={`Download version ${v.version}`}
                            className="cursor-pointer text-muted-foreground hover:text-foreground"
                          >
                            {downloading === v.id ? <Spinner /> : <Download size={16} strokeWidth={1.5} />}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
        )}
      </div>
      </div>
    </AppSheet>
  )
}
