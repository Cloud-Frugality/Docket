import { Download, PanelRightOpen } from 'lucide-react'
import { CardHeaderButton, EntityCard } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { MetricsBand, MetricsBandCell } from '@/components/shared/metrics-band'
import { DocumentStatusChip } from '@/components/shared/document-status-chip'
import { cn } from '@/lib/utils'
import { engagementTypeShort, formatDate, formatInstantDate } from '@/lib/format'
import { APPROVAL_STATE_LABELS, DOCUMENT_RECORD_LABEL } from '@/lib/document-types'
import type { RegisterDocument } from '@/lib/api/documents'
import { tr } from '@/lib/terms'

/** Matches the server's Expiring filter. */
const EXPIRING_DAYS = 60

/** PDF, Word or Excel, from the stored content type (the only three allowed). */
function formatOf(contentType: string) {
  if (contentType.includes('pdf')) return 'PDF'
  if (contentType.includes('word')) return 'Word'
  if (contentType.includes('sheet') || contentType.includes('excel')) return 'Excel'
  return 'File'
}

function sizeOf(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Where a signed binding document stands against today: expired, ending
 * within 60 days, or nothing to say.
 */
function windowTone(doc: RegisterDocument, todayIso: string): 'error' | 'warning' | null {
  // Only binding types keep an end date, so having one is the test.
  if (doc.status !== 'Signed' || !doc.effectiveTo) return null
  if (doc.effectiveTo < todayIso) return 'error'
  const soon = new Date(`${todayIso}T00:00:00Z`)
  soon.setUTCDate(soon.getUTCDate() + EXPIRING_DAYS)
  return doc.effectiveTo <= soon.toISOString().slice(0, 10) ? 'warning' : null
}

/**
 * One file on the Documents page. The body opens its details.
 */
export function DocumentCard({
  doc,
  todayIso,
  onOpen,
  onDownload,
  enterDelayMs,
}: {
  doc: RegisterDocument
  /** The infinite-scroll entrance delay. */
  enterDelayMs?: number
  todayIso: string
  onOpen: () => void
  onDownload: () => void
}) {
  const tone = windowTone(doc, todayIso)
  const effective =
    doc.effectiveFrom || doc.effectiveTo
      ? `${doc.effectiveFrom ? formatDate(doc.effectiveFrom) : 'Open'} – ${doc.effectiveTo ? formatDate(doc.effectiveTo) : 'Open'}`
      : '-'

  return (
    <EntityCard onClick={onOpen} className="text-foreground" dimmed={doc.recordArchived} enterDelayMs={enterDelayMs}>
      <EntityCard.Header
        title={doc.fileName}
        subtitle={doc.documentType}
        trailing={
          <span className="flex shrink-0 items-center gap-2">
            <CardHeaderButton icon={Download} label={`Download ${doc.fileName}`} onClick={onDownload} />
            <CardHeaderButton icon={PanelRightOpen} label={`Details of ${doc.fileName}`} onClick={onOpen} />
          </span>
        }
      />
      <MetricsBand>
        <MetricsBandCell value={<DocumentStatusChip status={doc.status} />} label="Status" />
        <MetricsBandCell value={doc.versionCount > 1 ? `v${doc.version} of ${doc.versionCount}` : `v${doc.version}`} label="Version" />
        <MetricsBandCell value={sizeOf(doc.sizeBytes)} label="Size" />
      </MetricsBand>

      <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
        <FieldRow label={tr('Client')} cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">{doc.clientName}</span>
        </FieldRow>
        <FieldRow
          label={doc.record === 'client' ? 'Filed On' : tr(DOCUMENT_RECORD_LABEL[doc.record])}
          cols="grid-cols-[1fr_2fr]"
          align="left"
          dense
          valueClassName="bg-card pl-4"
        >
          <span className="block truncate">{doc.record === 'client' ? tr('The client') : doc.recordName}</span>
        </FieldRow>
        <FieldRow label="Approval" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">
            {APPROVAL_STATE_LABELS[doc.approvalState]}
            {doc.onHold ? ', On Hold' : ''}
          </span>
        </FieldRow>
        <FieldRow label="Kept Until" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">{doc.onHold ? 'Hold Lifted' : doc.retainUntil ? formatDate(doc.retainUntil) : '-'}</span>
        </FieldRow>
        <FieldRow label="Reference" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">{doc.reference ?? '-'}</span>
        </FieldRow>
        <FieldRow label="Effective" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span
            className={cn('block truncate', tone === 'error' && 'text-error', tone === 'warning' && 'text-warning')}
            title={tone === 'error' ? 'This signed document has expired.' : tone === 'warning' ? 'Expires within 60 days.' : undefined}
          >
            {effective}
          </span>
        </FieldRow>
        <FieldRow label="Uploaded By" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">{doc.uploadedByDisplayName}</span>
        </FieldRow>
        <div className="grid min-h-8 grid-cols-3 items-center bg-surface-raised py-2">
          <span className="truncate px-2 text-center" title={doc.workType ?? undefined}>
            {engagementTypeShort(doc.workType)}
          </span>
          <span className="truncate px-2 text-center">{formatOf(doc.contentType)}</span>
          <span className="truncate px-2 text-center">{formatInstantDate(doc.createdAtUtc)}</span>
        </div>
      </div>
    </EntityCard>
  )
}
