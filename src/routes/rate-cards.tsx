import { useMemo, useState } from 'react'
import { CirclePlus } from 'lucide-react'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer, type FilterOption } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { AddCardSlot, TeamCardSkeleton } from '@/components/shared/card-skeletons'
import { RateCardCard } from '@/components/rate-cards/rate-card-card'
import { RateCardDrawer } from '@/components/rate-cards/rate-card-drawer'
import { usePermissions } from '@/hooks/use-permissions'
import { useRateCards } from '@/hooks/use-rate-cards'
import { useClients } from '@/hooks/use-clients'
import { useEngagementTypes } from '@/hooks/use-teams'
import { useOrgModules } from '@/hooks/use-org-locale'
import { rateCardOn } from '@/lib/org-modules'
import { useInfiniteList } from '@/hooks/use-infinite-list'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { LOADING_CARDS } from '@/lib/constants'
import { ANY_ENGAGEMENT_TYPE_LABEL, STANDARD_RATE_CARD_LABEL, deriveRateCardVersions } from '@/lib/rate-cards'
import { CARD_GAP, PANEL_BUTTON_PRIMARY, PANEL_PADDING } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'

const STATUS_OPTIONS: FilterOption[] = ['Active', 'Draft', 'Inactive'].map((s) => ({ value: s, label: s }))
// The standard card's client filter value; a select option cannot be ''.
const STANDARD = 'standard'

type RateCardFilters = { clients: string[]; statuses: string[] }
const NO_FILTERS: RateCardFilters = { clients: [], statuses: [] }

// Rate Cards: every card as a card, newest first. Each opens in the rate card
// drawer, which also makes new ones.
export default function RateCardsRoute() {
  const { can } = usePermissions()
  const cards = useRateCards()
  const modules = useOrgModules()
  const clients = useClients(modules.clients)
  const engagementTypes = useEngagementTypes()
  // A card for one client or one engagement type goes with its switch.
  const list = useMemo(
    () => (cards.data ?? []).filter((c) => rateCardOn(c, modules)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards.data, modules.clients, modules.engagements],
  )
  const versionOf = useMemo(() => deriveRateCardVersions(list), [list])

  const clientName = (id: string | null) =>
    id === null ? STANDARD_RATE_CARD_LABEL : (clients.data?.find((c) => c.id === id)?.clientName ?? tr('Unknown client'))
  const typeName = (id: string | null) =>
    id === null ? tr(ANY_ENGAGEMENT_TYPE_LABEL) : (engagementTypes.data?.find((t) => t.id === id)?.name ?? 'Unknown Type')

  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<RateCardFilters>(NO_FILTERS)
  // Kept after closing, so the drawer doesn't change card while it slides away.
  const [startWith, setStartWith] = useState<string | undefined>(undefined)
  const [drawerOpen, setDrawerOpenState] = useState(false)

  function openCard(id: string) {
    setStartWith(id)
    setDrawerOpenState(true)
  }

  const shown = list
    .filter(
      (c) =>
        (filters.clients.length === 0 || filters.clients.includes(c.clientId ?? STANDARD)) &&
        (filters.statuses.length === 0 || filters.statuses.includes(c.status)) &&
        (!search.trim() ||
          `${clientName(c.clientId)} ${typeName(c.engagementTypeId)}`.toLowerCase().includes(search.trim().toLowerCase())),
    )
    // Inactive cards sink; otherwise newest first, as the drawer lists them.
    .sort(
      (a, b) =>
        Number(a.status === 'Inactive') - Number(b.status === 'Inactive') ||
        b.effectiveFrom.localeCompare(a.effectiveFrom) ||
        a.id.localeCompare(b.id),
    )

  const filterDrawer = useDraftFilters(filters, setFilters, NO_FILTERS)
  const anyApplied = Object.values(filters).some((a) => a.length > 0)
  const anyDraft = Object.values(filterDrawer.draft).some((a) => a.length > 0)
  // Only the clients that have a card, with the standard card first.
  const clientOptions: FilterOption[] = [
    ...(list.some((c) => c.clientId === null) ? [{ value: STANDARD, label: STANDARD_RATE_CARD_LABEL }] : []),
    ...[...new Set(list.map((c) => c.clientId).filter((id): id is string => id !== null))]
      .map((id) => ({ value: id, label: clientName(id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]

  function clearFilters() {
    setSearch('')
    setFilters(NO_FILTERS)
  }

  const { containerRef, gridRef, capacity } = useGridCapacity(8)
  const infinite = useInfiniteList(shown, Math.max(1, capacity - 1), containerRef, shown.map((c) => c.id).join(','))
  const mayWrite = can('Rate Cards', 'write')

  return (
    // -m-6 cancels the shell's padding so the pane runs to the page edges.
    <div className="-m-6 h-svh">
      <section ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-6 overflow-y-auto', PANEL_PADDING)}>
        <div className="header-after-cards @container flex items-center gap-2">
          {mayWrite && (
            <Button size="sm" className={PANEL_BUTTON_PRIMARY} onClick={() => openCard('new')}>
              <CirclePlus size={14} />
              New Rate Card
            </Button>
          )}
          <CardFilterDrawer
            disabled={list.length === 0}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search Rate Cards"
            filtered={anyApplied || !!search}
            onClear={clearFilters}
            open={filterDrawer.open}
            onOpenChange={filterDrawer.setOpen}
            onApply={filterDrawer.apply}
            onDraftClear={filterDrawer.clear}
            draftFiltered={anyDraft}
          >
            {modules.clients && clientOptions.length > 0 && (
              <FilterMultiSelect
                label={tr('Client')}
                values={filterDrawer.draft.clients}
                onChange={(v) => filterDrawer.setDraft((d) => ({ ...d, clients: v }))}
                options={clientOptions}
                allLabel={tr('All Clients')}
              />
            )}
            <FilterMultiSelect
              label="Status"
              values={filterDrawer.draft.statuses}
              onChange={(v) => filterDrawer.setDraft((d) => ({ ...d, statuses: v }))}
              options={STATUS_OPTIONS}
              allLabel="All Statuses"
            />
          </CardFilterDrawer>
        </div>

        <div ref={gridRef} className={cn('card-stagger-list grid items-start grid-cols-[repeat(auto-fill,minmax(182px,203px))]', CARD_GAP)}>
          {cards.isLoading ? (
            Array.from({ length: Math.min(LOADING_CARDS, capacity) }).map((_, i) => <TeamCardSkeleton key={i} />)
          ) : cards.isError && cards.data === undefined ? (
            <EmptyState title="Could not load the rate cards." hint="Check your connection and try again." />
          ) : list.length === 0 ? (
            <EmptyState
              title="No rate cards yet."
              hint={
                mayWrite
                  ? modules.clients
                    ? tr('Start with the standard card: it prices every client without one of their own.')
                    : 'Start with the standard card.'
                  : undefined
              }
            />
          ) : infinite.shown.length === 0 ? (
            <EmptyState
              title="No rate cards match your filters."
              action={
                <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                  Clear Filter
                </Button>
              }
            />
          ) : (
            <>
              {mayWrite && (
                <AddCardSlot label="New rate card" transitionName="add-card-slot" onClick={() => openCard('new')} render={() => <TeamCardSkeleton />} />
              )}
              {infinite.shown.map((c) => (
                <RateCardCard
                  key={c.id}
                  card={c}
                  title={`${versionOf.get(c.id) ?? 'V1.0'} · ${clientName(c.clientId)}`}
                  typeName={modules.engagements ? typeName(c.engagementTypeId) : undefined}
                  onOpen={() => openCard(c.id)}
                />
              ))}
            </>
          )}
        </div>

        {infinite.hasMore && <div ref={infinite.sentinelRef} aria-hidden className="h-px shrink-0" />}
      </section>

      <RateCardDrawer open={drawerOpen} onOpenChange={setDrawerOpenState} startWith={startWith} />
    </div>
  )
}
