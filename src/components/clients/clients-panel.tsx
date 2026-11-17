import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { ClientCardSkeleton, GHOST_CARD } from '@/components/shared/card-skeletons'
import { HideInactiveButton } from '@/components/shared/hide-inactive-button'
import { ClientCard } from '@/components/clients/client-card'
import { ClientDialog, CreateClientDialog } from '@/components/clients/create-client-dialog'
import { NewDocumentDrawer } from '@/components/documents/new-document-drawer'
import { useClients, useDeleteClient, useSetClientArchived } from '@/hooks/use-clients'
import { usePermissions } from '@/hooks/use-permissions'
import { useCurrentTeam } from '@/context/team-context'
import { usePreferenceState } from '@/hooks/use-preference-state'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { useInfiniteList } from '@/hooks/use-infinite-list'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { useCardRemoval } from '@/hooks/use-card-removal'
import { INDUSTRIES, LOADING_CARDS } from '@/lib/constants'
import { PANEL_PADDING } from '@/lib/ui-classes'
import type { Client } from '@/types/entities'
import { CLIENT_GRID, GHOST_CARDS, HEADER_ROW, countryOptions, retiredRank, toOptions } from '@/components/clients/panel-shared'
import { tr } from '@/lib/terms'

export function ClientsPanel({
  onSelectClient,
}: {
  onSelectClient: (id: string) => void
}) {
  const query = useClients()
  // Kept apart from the route's selectedClientId, which opens a client and
  // replaces this panel, so a highlighted card could never be seen.
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  // Filters and search survive a refresh. The drill position lives in the URL.
  const [search, setSearch] = usePreferenceState('stencil-clients-search', '')
  const [countries, setCountries] = usePreferenceState<string[]>('stencil-clients-countries', [])
  const [industries, setIndustries] = usePreferenceState<string[]>('stencil-clients-industries', [])
  // Archived clients leave the list until asked for.
  const [hideArchived, setHideArchived] = usePreferenceState('stencil-clients-hide-archived', true)
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(
      { countries, industries },
      (next: { countries: string[]; industries: string[] }) => {
        setCountries(next.countries)
        setIndustries(next.industries)
      },
      { countries: [], industries: [] },
    )
  const [editingClient, setEditingClient] = useState<Client | null>(null)
  const [documentFor, setDocumentFor] = useState<Client | null>(null)
  const setArchived = useSetClientArchived()
  // Deleting outright is a global admin's alone. Everyone else archives.
  const { can } = usePermissions()
  const { isGlobalAdmin } = useCurrentTeam()
  const deleteClient = useDeleteClient()
  const { removingIds, removeWithAnimation } = useCardRemoval()

  const filtered = useMemo(
    () =>
      (query.data ?? [])
        .filter(
          (c) =>
            (!hideArchived || !c.isArchived) &&
            (countries.length === 0 || countries.includes(c.countryCode)) &&
            (industries.length === 0 || industries.includes(c.industry)),
        )
        // Archived clients sink behind live ones, each half A to Z.
        .sort((a, b) => retiredRank(a) - retiredRank(b) || a.clientName.localeCompare(b.clientName)),
    [query.data, countries, industries, hideArchived],
  )
  const { containerRef, gridRef, capacity } = useGridCapacity<HTMLDivElement>(8)

  const searched = useMemo(
    () => (search ? filtered.filter((c) => c.clientName.toLowerCase().includes(search.toLowerCase())) : filtered),
    [filtered, search],
  )
  // A screenful at a time, one short for the add slot.
  const infinite = useInfiniteList(
    searched,
    Math.max(1, capacity - 1),
    containerRef,
    JSON.stringify([search, countries, industries, hideArchived]),
  )
  const pageItems = infinite.shown

  function clearFilters() {
    setSearch('')
    setCountries([])
    setIndustries([])
  }
  // No clients at all, as opposed to a filter having emptied the page.
  const noClients = !query.isLoading && !(query.isError && query.data === undefined) &&
    (query.data ?? []).length === 0
  const anyApplied = countries.length > 0 || industries.length > 0
  const anyDraft = draft.countries.length > 0 || draft.industries.length > 0

  return (
    <div ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-6 overflow-y-auto', PANEL_PADDING)}>
      {/* The header rides the card grid so it lines up with the cards below. */}
      <div className={CLIENT_GRID}>
        <div className={HEADER_ROW}>
          {/* No trail here: this pane only shows with no client open, so the
              trail would only ever say "All Clients". */}
          <div className="flex items-center gap-2">
            {/* Dimmed while there are no clients, so the same button in the
                centred prompt is the one live thing on the page. */}
            <CreateClientDialog disabled={noClients} />
            <CardFilterDrawer
              // Reads the unfiltered count, so a filter that has emptied the
              // page can still be undone.
              disabled={query.isLoading || noClients}
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder={tr('Search Clients')}
              filtered={anyApplied || !!search}
              onClear={clearFilters}
              open={drawerOpen}
              onOpenChange={setDrawerOpen}
              onApply={applyDraft}
              onDraftClear={clearDraft}
              draftFiltered={anyDraft}
            >
              <FilterMultiSelect label="Country" values={draft.countries} onChange={(v) => setDraft((d) => ({ ...d, countries: v }))} options={countryOptions((query.data ?? []).map((c) => c.countryCode))} allLabel="All Countries" />
              <FilterMultiSelect label="Industry" values={draft.industries} onChange={(v) => setDraft((d) => ({ ...d, industries: v }))} options={toOptions(INDUSTRIES)} allLabel="All Industries" />
            </CardFilterDrawer>
            <HideInactiveButton
              hidden={hideArchived}
              onToggle={() => setHideArchived(!hideArchived)}
              noun="Archived"
              title={tr('Archived clients and their engagements')}
            />
          </div>
        </div>
      </div>

      {/* flex-1 while there are no clients, so the centred prompt sits in the
          middle of the page rather than the middle of the ghost cards. */}
      <div ref={gridRef} className={cn('relative', CLIENT_GRID, noClients && 'flex-1 content-start')}>
        {query.isLoading ? (
          // Capped, because a whole wall of shimmering cards reads as a much
          // longer wait than it is.
          Array.from({ length: Math.min(LOADING_CARDS, capacity) }).map((_, i) => (
            <ClientCardSkeleton key={i} delayMs={i * 600} />
          ))
        ) : query.isError && query.data === undefined ? (
          <EmptyState title={tr('Could not load the clients.')} hint="Check your connection and try again." />
        ) : noClients ? (
          // Ghost cards under the prompt, so an empty page still shows what
          // goes there.
          <>
            <CreateClientDialog asCard />
            {Array.from({ length: Math.min(GHOST_CARDS, Math.max(capacity - 1, 1)) }).map((_, i) => (
              <div key={`ghost-${i}`} aria-hidden className={GHOST_CARD}>
                <ClientCardSkeleton />
              </div>
            ))}
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              {/* EmptyState has no background, so the ghosts would show
                  through its text. */}
              <div className="pointer-events-auto rounded-card bg-background/85">
                <EmptyState
                  title={tr('No clients yet.')}
                  hint={tr('Add the first one and its engagements follow.')}
                  action={<CreateClientDialog />}
                />
              </div>
            </div>
          </>
        ) : pageItems.length === 0 ? (
          // No ghosts here: they would say there are no clients when the
          // filter is only hiding them.
          <EmptyState
            title={tr('No clients match your filters.')}
            action={
              <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                Clear Filter
              </Button>
            }
          />
        ) : (
          <>
            {/* First, so it never drops out of sight at the end of a long list. */}
            <CreateClientDialog asCard />
            {pageItems.map((client, index) => (
              <ClientCard
                key={client.id}
                enterDelayMs={infinite.enterDelay(index)}
                client={client}
                selected={client.id === highlightedId}
                // The tick only highlights. The card body opens the client.
                onSelectedChange={(next) => setHighlightedId(next ? client.id : null)}
                onClick={() => onSelectClient(client.id)}
                removing={removingIds.has(client.id)}
                engagements={
                  client.totalEngagements !== undefined
                    ? { active: client.activeEngagements ?? 0, total: client.totalEngagements }
                    : undefined
                }
                onEdit={() => setEditingClient(client)}
                onNewDocument={can('Documents', 'write') && !client.isArchived ? () => setDocumentFor(client) : undefined}
                onToggleArchived={
                  can('Clients', 'write')
                    ? (archived) => setArchived.mutate({ id: client.id, archived })
                    : undefined
                }
                // A rejected delete is what skips the exit animation.
                onDelete={
                  can('Clients', 'delete') && isGlobalAdmin
                    ? () => removeWithAnimation(client.id, () => deleteClient.mutateAsync(client.id))
                    : undefined
                }
              />
            ))}
          </>
        )}
      </div>

      {/* Scrolling this marker into view loads the next batch. */}
      {infinite.hasMore && <div ref={infinite.sentinelRef} aria-hidden className="h-px shrink-0" />}

      <NewDocumentDrawer
        open={!!documentFor}
        onOpenChange={(next) => !next && setDocumentFor(null)}
        client={documentFor ? { id: documentFor.id, name: documentFor.clientName } : undefined}
      />
      <ClientDialog
        open={!!editingClient}
        onOpenChange={(next) => !next && setEditingClient(null)}
        client={editingClient ?? undefined}
      />
    </div>
  )
}
