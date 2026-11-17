import type { ReactNode } from 'react'
import { useCallback, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { EngagementCardSkeleton } from '@/components/shared/card-skeletons'
import { EngagementCard } from '@/components/engagements/engagement-card'
import { EngagementDialog, CreateEngagementDialog } from '@/components/engagements/create-engagement-dialog'
import { NewDocumentDrawer } from '@/components/documents/new-document-drawer'
import { useClients } from '@/hooks/use-clients'
import { useAllEngagements, useDeleteEngagement, useEngagements } from '@/hooks/use-engagements'
import { usePermissions } from '@/hooks/use-permissions'
import { ALL_TEAMS, useCurrentTeam } from '@/context/team-context'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { usePreferenceState } from '@/hooks/use-preference-state'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { useInfiniteList } from '@/hooks/use-infinite-list'
import { typicalFold, useCardFolds } from '@/hooks/use-card-density'
import { FoldAllButton } from '@/components/shared/fold-all-button'
import { HideInactiveButton } from '@/components/shared/hide-inactive-button'
import { useCardRemoval } from '@/hooks/use-card-removal'
import { ENGAGEMENT_STATUSES, ENGAGEMENT_STATUS_LABELS } from '@/lib/constants'
import { PANEL_PADDING } from '@/lib/ui-classes'
import type { Engagement } from '@/types/entities'
import { ENGAGEMENT_GRID, HEADER_ROW, isEngagementLive, countryOptions, loadingRows, retiredRank } from '@/components/clients/panel-shared'
import { tr } from '@/lib/terms'

const STATUS_OPTIONS = ENGAGEMENT_STATUSES.map((s) => ({ value: s, label: ENGAGEMENT_STATUS_LABELS[s] }))

export function EngagementsPanel({
  clientId,
  allClients = false,
  breadcrumb,
}: {
  clientId: string | null
  /** Every client's engagements, for the All Engagements page. */
  allClients?: boolean
  /** The trail, built by the route. */
  breadcrumb: ReactNode
}) {
  const clientQuery = useEngagements(allClients ? null : clientId)
  const allQuery = useAllEngagements(allClients)
  const query = allClients ? allQuery : clientQuery
  // Archived clients can't take engagements, and a new one needs a team to own it.
  const clients = useClients()
  const client = clients.data?.find((c) => c.id === clientId)
  const { can } = usePermissions()
  const { teams, isGlobalAdmin, currentTeamId } = useCurrentTeam()
  const canCreateEngagement =
    can('Engagements', 'write') &&
    (isGlobalAdmin || teams.length > 0) &&
    (allClients || (client ? !client.isArchived : false))
  // The owning team's admins (and global admins) delete, which archives.
  const adminTeamIds = useMemo(
    () => new Set(teams.filter((t) => t.myRole === 'team_admin').map((t) => t.id)),
    [teams],
  )
  const canDelete = (e: Engagement) => can('Engagements', 'delete') && (isGlobalAdmin || adminTeamIds.has(e.teamId))
  const clientNameById = useMemo(
    () => new Map((clients.data ?? []).map((c) => [c.id, c.clientName])),
    [clients.data],
  )
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const prefix = allClients ? 'stencil-engagements-all-' : 'stencil-engagements-'
  const [search, setSearch] = usePreferenceState(`${prefix}search`, '')
  const [statuses, setStatuses] = usePreferenceState<string[]>(`${prefix}statuses`, [])
  const [locations, setLocations] = usePreferenceState<string[]>(`${prefix}locations`, [])
  // Only ever set on the All Engagements page, where the drawer offers it.
  const [clientIds, setClientIds] = usePreferenceState<string[]>(`${prefix}clients`, [])
  // Left empty, the list follows the switcher's current team.
  const [teamIds, setTeamIds] = usePreferenceState<string[]>(`${prefix}teams`, [])
  const effectiveTeamIds =
    teamIds.length > 0 ? teamIds : currentTeamId && currentTeamId !== ALL_TEAMS ? [currentTeamId] : []
  const [hideInactive, setHideInactive] = usePreferenceState(`${prefix}hide-inactive`, false)
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(
      { statuses, locations, clientIds, teamIds },
      (next: { statuses: string[]; locations: string[]; clientIds: string[]; teamIds: string[] }) => {
        setStatuses(next.statuses)
        setLocations(next.locations)
        setClientIds(next.clientIds)
        setTeamIds(next.teamIds)
      },
      { statuses: [], locations: [], clientIds: [], teamIds: [] },
    )
  const [editingEngagement, setEditingEngagement] = useState<Engagement | null>(null)
  const [documentFor, setDocumentFor] = useState<Engagement | null>(null)
  const deleteEngagement = useDeleteEngagement()
  const { removingIds, removeWithAnimation } = useCardRemoval()

  const filtered = useMemo(
    () =>
      (query.data ?? [])
        .filter((e) => {
          return (
            (statuses.length === 0 || statuses.includes(e.status)) &&
            (locations.length === 0 || locations.includes(e.countryCode)) &&
            (!allClients || clientIds.length === 0 || clientIds.includes(e.clientId)) &&
            (effectiveTeamIds.length === 0 || effectiveTeamIds.includes(e.teamId)) &&
            (!hideInactive || isEngagementLive(e))
          )
        })
        .sort((a, b) => retiredRank(a) - retiredRank(b) || a.engagementName.localeCompare(b.engagementName)),
    // effectiveTeamIds is rebuilt each render; its contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query.data, statuses, locations, allClients, clientIds, hideInactive, effectiveTeamIds.join()],
  )
  // Search matches the engagement's name, and on the All Engagements page its
  // client's as well.
  const matches = useCallback(
    (e: Engagement, s: string) => {
      const needle = s.toLowerCase()
      return (
        e.engagementName.toLowerCase().includes(needle) ||
        (allClients && (clientNameById.get(e.clientId) ?? '').toLowerCase().includes(needle))
      )
    },
    [allClients, clientNameById],
  )
  const { containerRef, gridRef, capacity, columns } = useGridCapacity<HTMLDivElement>(8)

  const searched = useMemo(
    () => (search ? filtered.filter((e) => matches(e, search)) : filtered),
    [filtered, search, matches],
  )
  // A screenful at a time, one short while the add slot shows.
  const infinite = useInfiniteList(
    searched,
    canCreateEngagement ? Math.max(1, capacity - 1) : capacity,
    containerRef,
    JSON.stringify([search, statuses, locations, clientIds, effectiveTeamIds, hideInactive]),
  )
  const pageItems = infinite.shown
  // Cards are open or folded to the name alone. Folded is stored as 'compact'
  // and drawn minimal, and anything not 'full' reads as folded.
  const { foldOf: storedFold, setAll } = useCardFolds('stencil-engagements-all-folds')
  const foldOf = (id: string) => (storedFold(id) === 'full' ? 'full' : 'compact')
  // A mixed set reads as open, so the first press folds.
  const uniformFold = (ids: string[]) =>
    ids.length > 0 && ids.every((id) => foldOf(id) === 'compact') ? 'compact' : 'full'
  const slotFold = typicalFold(pageItems.map((e) => foldOf(e.id)), 'full')
  function clearFilters() {
    setSearch('')
    setStatuses([])
    setLocations([])
    setClientIds([])
    setTeamIds([])
    setHideInactive(false)
  }
  const anyApplied = statuses.length > 0 || locations.length > 0 || clientIds.length > 0 || teamIds.length > 0
  const anyDraft =
    draft.statuses.length > 0 || draft.locations.length > 0 || draft.clientIds.length > 0 || draft.teamIds.length > 0
  const teamFilterOptions = teams.map((t) => ({ value: t.id, label: t.name }))
  // Only clients that have an engagement in the list.
  const clientFilterOptions = useMemo(
    () =>
      [...new Set((query.data ?? []).map((e) => e.clientId))]
        .map((id) => ({ value: id, label: clientNameById.get(id) ?? tr('Unknown client') }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [query.data, clientNameById],
  )

  return (
    <div
      ref={containerRef}
      className={cn('scrollbar-slim flex h-full flex-col gap-6 overflow-y-auto', PANEL_PADDING)}
    >
      {/* The header rides the card grid so it lines up with the cards below. */}
      <div className={ENGAGEMENT_GRID}>
        <div className={cn(HEADER_ROW, 'flex-wrap gap-x-6 gap-y-3')}>
          {!allClients && breadcrumb}
          {(clientId || allClients) && (
            <div className="flex items-center gap-2">
              {canCreateEngagement && <CreateEngagementDialog clientId={clientId} />}
              <FoldAllButton
                ids={searched.map((e) => e.id)}
                foldIds={(query.data ?? []).map((e) => e.id)}
                uniformFold={uniformFold}
                onSetAll={setAll}
                twoRung
              />
              <HideInactiveButton hidden={hideInactive} onToggle={() => setHideInactive(!hideInactive)} />
            <div className="flex items-center gap-2">
              <CardFilterDrawer
                search={search}
                onSearchChange={setSearch}
                searchPlaceholder={tr('Search Engagements')}
                filtered={anyApplied || !!search}
                onClear={clearFilters}
                open={drawerOpen}
                onOpenChange={setDrawerOpen}
                onApply={applyDraft}
                onDraftClear={clearDraft}
                draftFiltered={anyDraft}
              >
                {allClients && (
                  <FilterMultiSelect label={tr('Client')} values={draft.clientIds} onChange={(v) => setDraft((d) => ({ ...d, clientIds: v }))} options={clientFilterOptions} allLabel={tr('All Clients')} />
                )}
                <FilterMultiSelect label="Team" values={draft.teamIds} onChange={(v) => setDraft((d) => ({ ...d, teamIds: v }))} options={teamFilterOptions} allLabel="Current Team" />
                <FilterMultiSelect label="Status" values={draft.statuses} onChange={(v) => setDraft((d) => ({ ...d, statuses: v }))} options={STATUS_OPTIONS} allLabel="All Statuses" />
                <FilterMultiSelect label="Country" values={draft.locations} onChange={(v) => setDraft((d) => ({ ...d, locations: v }))} options={countryOptions((query.data ?? []).map((e) => e.countryCode))} allLabel="All Countries" />
              </CardFilterDrawer>
            </div>
            </div>
          )}
        </div>
      </div>

      {/* items-start so a folded card keeps its own height rather than
          stretching to its row's tallest. */}
      <div ref={gridRef} className={cn(ENGAGEMENT_GRID, 'items-start')}>
        {/* Skeletons while loading or with no client picked yet. */}
        {(!clientId && !allClients) || query.isLoading ? (
          Array.from({ length: loadingRows(columns, capacity) }).map((_, i) => (
            <EngagementCardSkeleton key={i} delayMs={i * 600} withClient={allClients} />
          ))
        ) : query.isError && query.data === undefined ? (
          <EmptyState title={tr('Could not load the engagements.')} hint="Check your connection and try again." />
        ) : pageItems.length === 0 ? (
          (query.data ?? []).length === 0 ? (
            <EmptyState
              title={tr('No engagements yet.')}
              hint={tr('Use New Engagement to add the first one.')}
            />
          ) : (
            <EmptyState
              title={tr('No engagements match your filters.')}
              action={
                <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                  Clear Filter
                </Button>
              }
            />
          )
        ) : (
          <>
            {/* First, so it never drops out of sight at the end of a long list. */}
            {(clientId || allClients) && canCreateEngagement && (
              <CreateEngagementDialog clientId={clientId} asCard cardFold={slotFold} />
            )}
            {pageItems.map((engagement, index) => (
              <EngagementCard
                key={engagement.id}
                enterDelayMs={infinite.enterDelay(index)}
                fold={foldOf(engagement.id) === 'full' ? 'full' : 'minimal'}
                onFoldChange={() => setAll([engagement.id], foldOf(engagement.id) === 'full' ? 'compact' : 'full')}
                engagement={engagement}
                clientName={allClients ? (clientNameById.get(engagement.clientId) ?? tr('Unknown client')) : undefined}
                selected={engagement.id === highlightedId}
                // The tick only highlights. The card body opens its drawer.
                onSelectedChange={(next) => setHighlightedId(next ? engagement.id : null)}
                onClick={() => setEditingEngagement(engagement)}
                removing={removingIds.has(engagement.id)}
                onEdit={() => setEditingEngagement(engagement)}
                onNewDocument={can('Documents', 'write') && isEngagementLive(engagement) ? () => setDocumentFor(engagement) : undefined}
                // A rejected delete is what skips the exit animation.
                onDelete={
                  canDelete(engagement)
                    ? () => removeWithAnimation(engagement.id, () => deleteEngagement.mutateAsync(engagement.id))
                    : undefined
                }
              />
            ))}
          </>
        )}
      </div>

      {/* Scrolling this marker into view loads the next batch. */}
      {infinite.hasMore && <div ref={infinite.sentinelRef} aria-hidden className="h-px shrink-0" />}

      <NewDocumentDrawer open={!!documentFor} onOpenChange={(next) => !next && setDocumentFor(null)} engagement={documentFor ?? undefined} />

      {(clientId || allClients) && (
        <EngagementDialog
          open={!!editingEngagement}
          onOpenChange={(next) => !next && setEditingEngagement(null)}
          clientId={editingEngagement?.clientId ?? clientId}
          engagement={editingEngagement ?? undefined}
        />
      )}
    </div>
  )
}
