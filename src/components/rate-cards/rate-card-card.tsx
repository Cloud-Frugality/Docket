import { PanelRightOpen } from 'lucide-react'
import { CardHeaderButton, EntityCard } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { StatusDot } from '@/components/shared/status-dot'
import { formatDate } from '@/lib/format'
import type { RateCard } from '@/types/entities'

const STATUS_TONE = { Active: 'success', Draft: 'info', Inactive: 'neutral' } as const

/**
 * One rate card on the Rate Cards page, in the same anatomy as the user and
 * team cards. Its title is the version and the client it prices.
 */
export function RateCardCard({
  card,
  title,
  typeName,
  onOpen,
}: {
  card: RateCard
  /** Its version and client, as the drawer names it. */
  title: string
  /** Absent while engagements are switched off. */
  typeName?: string
  onOpen: () => void
}) {
  return (
    <EntityCard onClick={onOpen} className="text-foreground" dimmed={card.status === 'Inactive'}>
      <EntityCard.Header
        title=""
        leading={<CardHeaderButton icon={PanelRightOpen} label={`Open ${title}`} onClick={onOpen} />}
      />
      <div className="-mx-4 truncate border-y border-border bg-surface-raised px-4 py-2 text-label" title={title}>
        {title}
      </div>
      <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
        {typeName !== undefined && (
          <RateCardRow label="Type">
            <span title={typeName}>{typeName}</span>
          </RateCardRow>
        )}
        <RateCardRow label="From">{formatDate(card.effectiveFrom)}</RateCardRow>
        <RateCardRow label="To">{card.effectiveTo ? formatDate(card.effectiveTo) : 'Open'}</RateCardRow>
        <RateCardRow label="Grades">{card.entries.length}</RateCardRow>
        <div className="grid min-h-8 grid-cols-2 items-center bg-surface-raised py-2">
          <span className="flex justify-center px-2">{card.currency}</span>
          <span className="flex justify-center px-2">
            <StatusDot tone={STATUS_TONE[card.status]} label={card.status} />
          </span>
        </div>
      </div>
    </EntityCard>
  )
}

// The same label column as the user and team cards.
function RateCardRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <FieldRow label={label} cols="grid-cols-[96px_1fr]" align="left" dense labelClassName="whitespace-nowrap" valueClassName="bg-card pl-4 truncate">
      {children}
    </FieldRow>
  )
}
