import { PanelRightOpen } from 'lucide-react'
import { CardHeaderButton, EntityCard } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { MetricsBand, MetricsBandCell } from '@/components/shared/metrics-band'
import { StatusDot, type StatusTone } from '@/components/shared/status-dot'
import { formatInstantDate } from '@/lib/format'
import { GENERATED_DOCUMENT_STATUS_LABELS, type GeneratedDocumentStatus } from '@/lib/constants'
import type { GeneratedDocument } from '@/lib/api/generated-documents'
import { useOrgModules } from '@/hooks/use-org-locale'
import { tr } from '@/lib/terms'

export const GENERATED_STATUS_TONE: Record<GeneratedDocumentStatus, StatusTone> = {
  draft: 'info',
  in_review: 'warning',
  approved: 'success',
  rejected: 'error',
  final: 'success',
  superseded: 'neutral',
}

/** One generated document on the Documents page. The card opens it. */
export function GeneratedDocumentCard({
  doc,
  onOpen,
  enterDelayMs,
}: {
  doc: GeneratedDocument
  onOpen: () => void
  /** The infinite-scroll entrance delay. */
  enterDelayMs?: number
}) {
  // Switched off, the row stays only on a document that already has one.
  const modules = useOrgModules()
  return (
    <EntityCard onClick={onOpen} className="text-foreground" dimmed={doc.recordArchived} enterDelayMs={enterDelayMs}>
      <EntityCard.Header
        title={doc.title}
        subtitle={doc.referenceNumber}
        trailing={<CardHeaderButton icon={PanelRightOpen} label={`Open ${doc.title}`} onClick={onOpen} />}
      />
      <MetricsBand>
        <MetricsBandCell value={<StatusDot tone={GENERATED_STATUS_TONE[doc.status]} label={GENERATED_DOCUMENT_STATUS_LABELS[doc.status]} />} label="Status" />
        <MetricsBandCell value={doc.categoryName || '-'} label="Category" />
        <MetricsBandCell value={doc.currency} label="Currency" />
      </MetricsBand>

      <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
        {(modules.clients || doc.clientName) && (
          <FieldRow label={tr('Client')} cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
            <span className="block truncate">{doc.clientName || '-'}</span>
          </FieldRow>
        )}
        {(modules.engagements || doc.engagementName) && (
          <FieldRow label={tr('Engagement')} cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
            <span className="block truncate">{doc.engagementName || '-'}</span>
          </FieldRow>
        )}
        <FieldRow label="Template" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">{doc.templateName}</span>
        </FieldRow>
        <FieldRow label="Created By" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
          <span className="block truncate">{doc.createdByDisplayName}</span>
        </FieldRow>
        <div className="grid min-h-8 grid-cols-2 items-center bg-surface-raised py-2">
          <span className="truncate px-2 text-center">{doc.teamName}</span>
          <span className="truncate px-2 text-center">{formatInstantDate(doc.createdAtUtc)}</span>
        </div>
      </div>
    </EntityCard>
  )
}
