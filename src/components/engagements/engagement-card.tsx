import { ChevronDown, FilePlus2, PanelRightOpen, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CardHeaderButton, EntityCard, useCardConfirm } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { StatusDot } from '@/components/shared/status-dot'
import { isEngagementLive } from '@/components/clients/panel-shared'
import { cn } from '@/lib/utils'
import { engagementTypeShort, formatDate } from '@/lib/format'
import { cardTransitionName } from '@/lib/view-transition'
import { ENGAGEMENT_STATUS_LABELS } from '@/lib/constants'
import type { CardFold } from '@/hooks/use-card-density'
import type { Engagement } from '@/types/entities'
import { tr } from '@/lib/terms'

// Deleting archives, and is for the owning team's admins.
export function EngagementCard({
  engagement,
  selected,
  onSelectedChange,
  onClick,
  onEdit,
  onNewDocument,
  onDelete,
  removing,
  clientName,
  enterDelayMs,
  fold = 'full',
  onFoldChange,
}: {
  engagement: Engagement
  /** Given only on the All Engagements page. Inside a client the trail already says. */
  clientName?: string
  enterDelayMs?: number
  /** Full and compact show the rows, minimal only the header and name. */
  fold?: CardFold
  onFoldChange?: () => void
  selected: boolean
  onSelectedChange: (selected: boolean) => void
  onClick?: () => void
  onEdit?: () => void
  onNewDocument?: () => void
  onDelete?: () => void
  removing?: boolean
}) {
  const { confirm, setConfirm } = useCardConfirm()

  const actions = (
    <span className="flex shrink-0 items-center gap-2">
      {onFoldChange && (
        <CardHeaderButton
          icon={ChevronDown}
          label={fold === 'minimal' ? 'Show the details' : 'Hide the details'}
          expanded={fold !== 'minimal'}
          onClick={onFoldChange}
          iconClassName={cn('transition-transform', fold === 'minimal' && '-rotate-90')}
        />
      )}
      {onDelete && (
        <CardHeaderButton
          icon={Trash2}
          label={`Delete ${engagement.engagementName}`}
          onClick={() => setConfirm('delete')}
          danger
        />
      )}
      {onNewDocument && (
        <CardHeaderButton icon={FilePlus2} label={`New document for ${engagement.engagementName}`} onClick={onNewDocument} />
      )}
      {onEdit && (
        <CardHeaderButton
          icon={PanelRightOpen}
          label={`Edit ${engagement.engagementName}`}
          onClick={onEdit}
        />
      )}
    </span>
  )

  return (
    <>
      <EntityCard
        selected={selected}
        onClick={onClick}
        exiting={removing}
        dimmed={!isEngagementLive(engagement)}
        enterDelayMs={enterDelayMs}
        transitionName={onFoldChange ? cardTransitionName(engagement.id) : undefined}
        className="text-foreground"
      >
        <EntityCard.Header
          title=""
          checked={selected}
          onCheckedChange={onSelectedChange}
          leading={actions}
        />

        <div
          className={cn(
            '-mx-4 truncate border-t border-border bg-surface-raised px-4 py-2 text-label',
            // Folded, this row is the bottom of the card.
            fold === 'minimal' ? '-mb-4' : 'border-b',
          )}
        >
          {engagement.engagementName}
        </div>

        {/* 1fr_2fr so the label column sits on the same tracks as the footer
            line's thirds. */}
        {fold !== 'minimal' && (
        <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
          {clientName !== undefined && (
            <FieldRow label={tr('Client')} cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4 truncate">
              {clientName}
            </FieldRow>
          )}
          <FieldRow label="Team" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4 truncate">
            {engagement.teamName || '-'}
          </FieldRow>
          <FieldRow label="Duration" cols="grid-cols-[1fr_2fr]" align="left" dense valueClassName="bg-card pl-4">
            {formatDate(engagement.startDate)} – {formatDate(engagement.endDate)}
          </FieldRow>
          {/* The type is shortened (PS, MS, POC) and the country shown as its
              code so all three fit. */}
          <div className="grid min-h-8 grid-cols-3 items-center bg-surface-raised py-2">
            <span className="truncate px-2 text-center" title={engagement.engagementTypeName}>{engagementTypeShort(engagement.engagementTypeName)}</span>
            <span className="flex items-center justify-center gap-1.5 px-2">
              {/* Empty alt: the country code alongside already carries the meaning. */}
              <img
                src={`/flags/${engagement.countryCode}.png`}
                alt=""
                loading="lazy"
                className="size-4 shrink-0"
              />
              {engagement.countryCode}
            </span>
            <span className="flex justify-center px-2">
              <StatusDot
                tone={engagement.status === 'active' ? 'success' : engagement.status === 'prospective' ? 'info' : 'neutral'}
                label={ENGAGEMENT_STATUS_LABELS[engagement.status]}
              />
            </span>
          </div>
        </div>
        )}
      </EntityCard>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={tr('Delete Engagement')}
        message={`Delete ${engagement.engagementName}? It leaves every list. Its files are kept.`}
        confirmLabel="Delete"
        onConfirm={() => {
          if (confirm === 'delete') onDelete?.()
          setConfirm(null)
        }}
      />
    </>
  )
}
