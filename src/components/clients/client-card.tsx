import { Archive, ArchiveRestore, FilePlus2, PanelRightOpen, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CardHeaderButton, EntityCard, useCardConfirm } from '@/components/shared/entity-card'
import { MetricsBand, MetricsBandCell } from '@/components/shared/metrics-band'
import { StatusDot } from '@/components/shared/status-dot'
import type { Client } from '@/types/entities'
import { tr } from '@/lib/terms'

// Archiving takes the client and its engagements out of the lists but keeps
// every document. Deleting outright is for global admins.
export function ClientCard({
  client,
  selected,
  onSelectedChange,
  onClick,
  onEdit,
  onNewDocument,
  engagements,
  onToggleArchived,
  onDelete,
  removing,
  enterDelayMs,
}: {
  client: Client
  /** Active and total engagements. Undefined while the counts load. */
  engagements?: { active: number; total: number }
  selected: boolean
  onSelectedChange: (selected: boolean) => void
  onClick?: () => void
  onEdit?: () => void
  onNewDocument?: () => void
  /** Archive (true) or restore (false). */
  onToggleArchived?: (archived: boolean) => void
  onDelete?: () => void
  removing?: boolean
  /** The infinite-scroll entrance delay (use-infinite-list.ts). */
  enterDelayMs?: number
}) {
  const archived = client.isArchived
  const { confirm, setConfirm, shown } = useCardConfirm()

  return (
    <>
      <EntityCard
        enterDelayMs={enterDelayMs}
        selected={selected}
        onClick={onClick}
        exiting={removing}
        dimmed={archived}
        className="text-foreground"
      >
        {/* The card's own click drills into engagements, so everything else
            is a button. */}
        <EntityCard.Header
          title=""
          checked={selected}
          onCheckedChange={onSelectedChange}
          leading={
            <span className="flex shrink-0 items-center gap-2">
              {onToggleArchived && (
                <CardHeaderButton
                  // Only archiving confirms. Restoring is the safe direction.
                  icon={archived ? ArchiveRestore : Archive}
                  label={archived ? `Restore ${client.clientName}` : `Archive ${client.clientName}`}
                  onClick={() => (archived ? onToggleArchived(false) : setConfirm('disable'))}
                />
              )}
              {onDelete && (
                <CardHeaderButton
                  icon={Trash2}
                  label={`Delete ${client.clientName}`}
                  onClick={() => setConfirm('delete')}
                  danger
                />
              )}
              {onNewDocument && (
                <CardHeaderButton icon={FilePlus2} label={`New document for ${client.clientName}`} onClick={onNewDocument} />
              )}
              {onEdit && <CardHeaderButton icon={PanelRightOpen} label={tr('Edit client')} onClick={onEdit} />}
            </span>
          }
        />

        <div className="-mx-4 -mb-3 truncate border-t border-border bg-surface-raised px-4 py-2 text-label">
          {client.clientName}
        </div>

        <MetricsBand>
          <MetricsBandCell
            value={engagements ? `${engagements.active}/${engagements.total}` : '-'}
            label={tr('Engagements')}
            percent={engagements && engagements.total > 0 ? (engagements.active / engagements.total) * 100 : undefined}
          />
        </MetricsBand>

        {/* Not a FieldRow: its label column would cost one of the three values.
            No horizontal padding on the row, so its thirds stay on the same
            tracks as the metrics band above. */}
        <div className="-mx-4 -mt-3 -mb-4 grid min-h-8 grid-cols-3 items-center bg-surface-raised py-2 text-label">
          <span className="truncate px-2 text-center">{client.industry}</span>
          <span className="flex items-center justify-center gap-1.5 px-2">
            {/* Empty alt: the country code alongside already carries the meaning. */}
            <img src={`/flags/${client.countryCode}.png`} alt="" loading="lazy" className="size-4 shrink-0" />
            {client.countryCode}
          </span>
          <span className="flex justify-center px-2">
            <StatusDot tone={archived ? 'neutral' : 'success'} label={archived ? 'Archived' : 'Active'} />
          </span>
        </div>
      </EntityCard>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={tr(shown === 'disable' ? 'Archive Client' : 'Delete Client')}
        message={
          shown === 'disable'
            ? `Archive ${client.clientName}? ${tr('It and its engagements leave the lists. Its documents are kept, and you can restore it later.')}`
            : `Delete ${client.clientName}${tr(', all of its engagements and every file under them. This cannot be undone.')}`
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
