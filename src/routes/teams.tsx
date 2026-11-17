import { useMemo, useState } from 'react'
import { CirclePlus } from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer, type FilterOption } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { AddCardSlot, TeamCardSkeleton } from '@/components/shared/card-skeletons'
import { TeamCard } from '@/components/teams/team-card'
import { STATUS_OPTIONS, TeamDrawer } from '@/components/teams/team-drawer'
import { TeamDialog } from '@/components/teams/team-dialog'
import { useDeleteTeam, useTeamsOverview, useUpdateTeam } from '@/hooks/use-teams'
import { useInfiniteList } from '@/hooks/use-infinite-list'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { LOADING_CARDS } from '@/lib/constants'
import { countryName } from '@/lib/format'
import { CARD_GAP, PANEL_BUTTON_PRIMARY, PANEL_PADDING } from '@/lib/ui-classes'
import type { Team } from '@/lib/api/teams'

type TeamFilters = { countries: string[]; statuses: string[] }
const NO_TEAM_FILTERS: TeamFilters = { countries: [], statuses: [] }

// Teams: every team the caller can see, as cards. Each opens in its drawer.
// Global admins create, deactivate and delete teams; team admins run theirs.
export default function TeamsRoute() {
  const overview = useTeamsOverview()
  const isGlobalAdmin = overview.data?.isGlobalAdmin ?? false
  const teams = useMemo(() => overview.data?.teams ?? [], [overview.data])
  const updateTeam = useUpdateTeam()
  const deleteTeam = useDeleteTeam()

  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<TeamFilters>(NO_TEAM_FILTERS)
  // Kept after closing, so the drawer doesn't empty while it slides away.
  const [openId, setOpenId] = useState<string | null>(null)
  const [teamOpen, setTeamOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  const shown = useMemo(
    () =>
      teams
        .filter(
          (t) =>
            (filters.countries.length === 0 || filters.countries.includes(t.countryCode)) &&
            (filters.statuses.length === 0 || filters.statuses.includes(t.isActive ? 'active' : 'inactive')) &&
            (!search.trim() || t.name.toLowerCase().includes(search.trim().toLowerCase())),
        )
        // Inactive teams sink behind active ones, as on every card grid.
        .sort((a, b) => Number(!a.isActive) - Number(!b.isActive) || a.name.localeCompare(b.name)),
    [teams, filters, search],
  )

  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(filters, setFilters, NO_TEAM_FILTERS)
  const anyApplied = Object.values(filters).some((a) => a.length > 0)
  const anyDraft = Object.values(draft).some((a) => a.length > 0)
  // Only the countries the teams are in, by name.
  const countryOptions: FilterOption[] = [...new Set(teams.map((t) => t.countryCode).filter(Boolean))]
    .map((code) => ({ value: code, label: countryName(code), flagCode: code }))
    .sort((a, b) => a.label.localeCompare(b.label))

  function openTeam(id: string) {
    setOpenId(id)
    setTeamOpen(true)
  }

  function clearFilters() {
    setSearch('')
    setFilters(NO_TEAM_FILTERS)
  }

  async function setTeamActive(team: Team, active: boolean) {
    try {
      await updateTeam.mutateAsync({ teamId: team.id, input: { name: team.name, countryCode: team.countryCode, isActive: active } })
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to change the team.')
    }
  }

  const { containerRef, gridRef, capacity } = useGridCapacity(8)
  const infinite = useInfiniteList(shown, Math.max(1, capacity - 1), containerRef, shown.map((t) => t.id).join(','))

  return (
    // -m-6 cancels the shell's padding so the pane runs to the page edges.
    <div className="-m-6 h-svh">
      <section ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-6 overflow-y-auto', PANEL_PADDING)}>
        <div className="header-after-cards @container flex items-center gap-2">
          {isGlobalAdmin && (
            <Button size="sm" className={PANEL_BUTTON_PRIMARY} onClick={() => setCreating(true)}>
              <CirclePlus size={14} />
              New Team
            </Button>
          )}
          <CardFilterDrawer
            disabled={teams.length === 0}
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search Teams"
            filtered={anyApplied || !!search}
            onClear={clearFilters}
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            onApply={applyDraft}
            onDraftClear={clearDraft}
            draftFiltered={anyDraft}
          >
            {countryOptions.length > 0 && (
              <FilterMultiSelect label="Country" values={draft.countries} onChange={(v) => setDraft((d) => ({ ...d, countries: v }))} options={countryOptions} allLabel="All Countries" />
            )}
            <FilterMultiSelect label="Status" values={draft.statuses} onChange={(v) => setDraft((d) => ({ ...d, statuses: v }))} options={STATUS_OPTIONS} allLabel="All Statuses" />
          </CardFilterDrawer>
        </div>

        <div ref={gridRef} className={cn('card-stagger-list grid items-start grid-cols-[repeat(auto-fill,minmax(182px,203px))]', CARD_GAP)}>
          {overview.isLoading ? (
            Array.from({ length: Math.min(LOADING_CARDS, capacity) }).map((_, i) => <TeamCardSkeleton key={i} />)
          ) : overview.isError && overview.data === undefined ? (
            <EmptyState title="Could not load the teams." hint="Check your connection and try again." />
          ) : teams.length === 0 ? (
            <EmptyState
              title="No teams yet."
              hint={isGlobalAdmin ? 'Create a team, then add its members.' : 'You are not in a team yet. Ask a global admin to add you.'}
            />
          ) : infinite.shown.length === 0 ? (
            <EmptyState
              title="No teams match your filters."
              action={
                <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                  Clear Filter
                </Button>
              }
            />
          ) : (
            <>
              {isGlobalAdmin && (
                <AddCardSlot label="New team" transitionName="add-card-slot" onClick={() => setCreating(true)} render={() => <TeamCardSkeleton />} />
              )}
              {infinite.shown.map((t) => (
                <TeamCard
                  key={t.id}
                  team={t}
                  onOpen={() => openTeam(t.id)}
                  // A global admin's. The card confirms first.
                  onToggleActive={isGlobalAdmin ? (active) => void setTeamActive(t, active) : undefined}
                  onDelete={isGlobalAdmin ? () => deleteTeam.mutate(t.id) : undefined}
                />
              ))}
            </>
          )}
        </div>

        {infinite.hasMore && <div ref={infinite.sentinelRef} aria-hidden className="h-px shrink-0" />}
      </section>

      <TeamDrawer open={teamOpen} onOpenChange={setTeamOpen} teamId={openId} />
      {/* A new team opens straight into its drawer, to add members. */}
      <TeamDialog open={creating} onOpenChange={setCreating} onCreated={openTeam} />
    </div>
  )
}
