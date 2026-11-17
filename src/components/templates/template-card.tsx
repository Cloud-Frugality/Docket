import { Archive, ArchiveRestore, PanelRightOpen, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CardHeaderButton, EntityCard, useCardConfirm } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { MetricsBand, MetricsBandCell } from '@/components/shared/metrics-band'
import { StatusDot } from '@/components/shared/status-dot'
import { formatInstantDate } from '@/lib/format'
import { TEMPLATE_STATUS_LABELS } from '@/lib/constants'
import type { TemplateSummary } from '@/lib/api/templates'
import { useOrgModules } from '@/hooks/use-org-locale'
import { tr } from '@/lib/terms'

/** What a document made from the template is filed against. */
export function attachesTo(t: Pick<TemplateSummary, 'requiresClient' | 'requiresEngagement'>) {
  if (t.requiresEngagement) return tr('Client and Engagement')
  if (t.requiresClient) return tr('Client')
  return 'Nothing'
}

/**
 * One template, in the card anatomy every page uses. The body opens the
 * editor.
 */
export function TemplateCard({
  template,
  onOpen,
  onToggleArchived,
  onDelete,
  removing,
  enterDelayMs,
}: {
  template: TemplateSummary
  onOpen: () => void
  /** Archive (true) or restore (false); absent without the right. */
  onToggleArchived?: (archived: boolean) => void
  /** Only a never-published template deletes; absent otherwise. */
  onDelete?: () => void
  removing?: boolean
  enterDelayMs?: number
}) {
  const { confirm, setConfirm, shown } = useCardConfirm()
  const modules = useOrgModules()
  const archived = template.status === 'archived'
  const tone = template.status === 'published' ? 'success' : template.status === 'draft' ? 'info' : 'neutral'

  return (
    <>
      <EntityCard onClick={onOpen} className="text-foreground" dimmed={archived} exiting={removing} enterDelayMs={enterDelayMs}>
        <EntityCard.Header
          title={template.name}
          subtitle={template.documentCategoryName || 'No Category'}
          trailing={
            <span className="flex shrink-0 items-center gap-2">
              {onToggleArchived && (
                <CardHeaderButton
                  // Names what the press does. Only archiving confirms.
                  icon={archived ? ArchiveRestore : Archive}
                  label={archived ? `Restore ${template.name}` : `Archive ${template.name}`}
                  onClick={() => (archived ? onToggleArchived(false) : setConfirm('disable'))}
                />
              )}
              {onDelete && (
                <CardHeaderButton icon={Trash2} label={`Delete ${template.name}`} onClick={() => setConfirm('delete')} danger />
              )}
              <CardHeaderButton icon={PanelRightOpen} label={`Open ${template.name}`} onClick={onOpen} />
            </span>
          }
        />
        <MetricsBand>
          <MetricsBandCell value={<StatusDot tone={tone} label={TEMPLATE_STATUS_LABELS[template.status]} />} label="Status" />
          <MetricsBandCell value={template.currentVersion > 0 ? `v${template.currentVersion}` : '-'} label="Version" />
          <MetricsBandCell
            value={template.currentVersion > 0 && template.hasUnpublishedChanges ? 'Yes' : 'No'}
            label="Unpublished"
          />
        </MetricsBand>

        <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
          <FieldRow label="Owner" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
            <span className="block truncate">{template.scope === 'organisation' ? 'Organisation' : template.teamName}</span>
          </FieldRow>
          {modules.engagements && (
            <FieldRow label="Type" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
              <span className="block truncate">{template.engagementTypeName || 'Any'}</span>
            </FieldRow>
          )}
          {modules.clients && (
            <FieldRow label="Attaches To" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
              <span className="block truncate">{attachesTo(template)}</span>
            </FieldRow>
          )}
          <FieldRow label="Updated" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
            <span className="block truncate">
              {formatInstantDate(template.updatedAtUtc)} by {template.updatedByDisplayName}
            </span>
          </FieldRow>
        </div>
      </EntityCard>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={shown === 'disable' ? 'Archive Template' : 'Delete Template'}
        message={
          shown === 'disable'
            ? `Archive ${template.name}? It stops being offered for new documents. Its versions are kept, and you can restore it later.`
            : `Delete ${template.name}? It was never published. This cannot be undone.`
        }
        confirmLabel={shown === 'disable' ? 'Archive' : 'Delete'}
        onConfirm={() => {
          if (confirm === 'delete') onDelete?.()
          if (confirm === 'disable') onToggleArchived?.(true)
          setConfirm(null)
        }}
      />
    </>
  )
}
