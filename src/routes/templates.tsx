import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { CirclePlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer } from '@/components/shared/filter-drawer'
import { HideInactiveButton } from '@/components/shared/hide-inactive-button'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { TemplateCard } from '@/components/templates/template-card'
import { TemplateDetailsDrawer } from '@/components/templates/template-details-drawer'
import { CLIENT_GRID, HEADER_ROW } from '@/components/clients/panel-shared'
import { useDeleteTemplate, useSetTemplateArchived, useTemplates } from '@/hooks/use-templates'
import { usePermissions } from '@/hooks/use-permissions'
import { usePreferenceState } from '@/hooks/use-preference-state'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { useInfiniteList } from '@/hooks/use-infinite-list'
import { useCardRemoval } from '@/hooks/use-card-removal'
import { useIsMobile } from '@/hooks/use-mobile'
import { ALL_TEAMS, useCurrentTeam } from '@/context/team-context'
import { TEMPLATE_STATUSES, TEMPLATE_STATUS_LABELS } from '@/lib/constants'
import { PANEL_BUTTON_PRIMARY, PANEL_PADDING } from '@/lib/ui-classes'

const ORGANISATION = 'organisation'
const STATUS_OPTIONS = TEMPLATE_STATUSES.map((s) => ({ value: s, label: TEMPLATE_STATUS_LABELS[s] }))

/**
 * Every organisation template and your teams' own, as cards. Left alone, the
 * Owner filter follows the switcher's current team (its templates plus the
 * organisation's).
 */
export default function TemplatesRoute() {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const query = useTemplates()
  const { can } = usePermissions()
  const { teams, isGlobalAdmin, currentTeamId } = useCurrentTeam()
  const setArchived = useSetTemplateArchived()
  const deleteTemplate = useDeleteTemplate()
  const { removingIds, removeWithAnimation } = useCardRemoval()
  const [creating, setCreating] = useState(false)

  const [search, setSearch] = usePreferenceState('stencil-templates-search', '')
  const [owners, setOwners] = usePreferenceState<string[]>('stencil-templates-owners', [])
  const [categories, setCategories] = usePreferenceState<string[]>('stencil-templates-categories', [])
  const [statuses, setStatuses] = usePreferenceState<string[]>('stencil-templates-statuses', [])
  const [hideArchived, setHideArchived] = usePreferenceState('stencil-templates-hide-archived', true)
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(
      { owners, categories, statuses },
      (next: { owners: string[]; categories: string[]; statuses: string[] }) => {
        setOwners(next.owners)
        setCategories(next.categories)
        setStatuses(next.statuses)
      },
      { owners: [], categories: [], statuses: [] },
    )

  // Creating needs the role's write and something to own: the organisation
  // (global admins) or a team the caller runs.
  const canCreate = can('Templates', 'write') && (isGlobalAdmin || teams.some((t) => t.myRole === 'team_admin'))
  const effectiveOwners =
    owners.length > 0 ? owners : currentTeamId && currentTeamId !== ALL_TEAMS ? [ORGANISATION, currentTeamId] : []

  const list = query.data ?? []
  const filtered = useMemo(
    () =>
      list
        .filter(
          (t) =>
            (!hideArchived || t.status !== 'archived') &&
            (effectiveOwners.length === 0 || effectiveOwners.includes(t.scope === 'organisation' ? ORGANISATION : (t.teamId ?? ''))) &&
            (categories.length === 0 || categories.includes(t.documentCategoryId ?? '')) &&
            (statuses.length === 0 || statuses.includes(t.status)) &&
            (!search || t.name.toLowerCase().includes(search.toLowerCase())),
        )
        .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived') || a.name.localeCompare(b.name)),
    // effectiveOwners is rebuilt each render; its contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, hideArchived, effectiveOwners.join(), categories, statuses, search],
  )
  const { containerRef, gridRef, capacity } = useGridCapacity<HTMLDivElement>(8)
  const infinite = useInfiniteList(filtered, capacity, containerRef, JSON.stringify([search, effectiveOwners, categories, statuses, hideArchived]))

  const ownerOptions = [
    { value: ORGANISATION, label: 'Organisation' },
    ...teams.map((t) => ({ value: t.id, label: t.name })),
  ]
  const categoryOptions = [...new Map(list.filter((t) => t.documentCategoryId).map((t) => [t.documentCategoryId!, t.documentCategoryName])).entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const anyApplied = owners.length > 0 || categories.length > 0 || statuses.length > 0
  const anyDraft = draft.owners.length > 0 || draft.categories.length > 0 || draft.statuses.length > 0
  function clearFilters() {
    setSearch('')
    setOwners([])
    setCategories([])
    setStatuses([])
  }
  const empty = !query.isLoading && !(query.isError && query.data === undefined) && list.length === 0

  const panel = (
    <div ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-6 overflow-y-auto', PANEL_PADDING)}>
      <div className={CLIENT_GRID}>
        <div className={HEADER_ROW}>
          <div className="flex items-center gap-2">
            {canCreate && (
              <Button size="sm" className={PANEL_BUTTON_PRIMARY} onClick={() => setCreating(true)}>
                <CirclePlus size={14} />
                New Template
              </Button>
            )}
            <CardFilterDrawer
              disabled={query.isLoading || empty}
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search Templates"
              filtered={anyApplied || !!search}
              onClear={clearFilters}
              open={drawerOpen}
              onOpenChange={setDrawerOpen}
              onApply={applyDraft}
              onDraftClear={clearDraft}
              draftFiltered={anyDraft}
            >
              <FilterMultiSelect label="Owner" values={draft.owners} onChange={(v) => setDraft((d) => ({ ...d, owners: v }))} options={ownerOptions} allLabel="Current Team" />
              <FilterMultiSelect label="Category" values={draft.categories} onChange={(v) => setDraft((d) => ({ ...d, categories: v }))} options={categoryOptions} allLabel="All Categories" />
              <FilterMultiSelect label="Status" values={draft.statuses} onChange={(v) => setDraft((d) => ({ ...d, statuses: v }))} options={STATUS_OPTIONS} allLabel="All Statuses" />
            </CardFilterDrawer>
            <HideInactiveButton
              hidden={hideArchived}
              onToggle={() => setHideArchived(!hideArchived)}
              noun="Archived"
              title="Archived templates"
            />
          </div>
        </div>
      </div>

      <div ref={gridRef} className={cn('relative', CLIENT_GRID)}>
        {query.isLoading ? (
          <div className="col-span-full flex items-center justify-center py-16">
            <Spinner />
          </div>
        ) : query.isError && query.data === undefined ? (
          <EmptyState title="Could not load the templates." hint="Check your connection and try again." />
        ) : empty ? (
          <EmptyState
            title="No templates yet."
            hint={canCreate ? 'Create one, write its sections, then publish it.' : 'Templates your teams can use appear here.'}
          />
        ) : infinite.shown.length === 0 ? (
          <EmptyState
            title="No templates match your filters."
            action={
              <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                Clear Filter
              </Button>
            }
          />
        ) : (
          infinite.shown.map((t, index) => (
            <TemplateCard
              key={t.id}
              template={t}
              enterDelayMs={infinite.enterDelay(index)}
              removing={removingIds.has(t.id)}
              onOpen={() => navigate(`/templates/${t.id}`)}
              onToggleArchived={
                t.canEdit && can('Templates', 'delete') ? (archived) => setArchived.mutate({ id: t.id, archived }) : undefined
              }
              onDelete={
                t.canEdit && can('Templates', 'delete') && t.currentVersion === 0
                  ? () => removeWithAnimation(t.id, () => deleteTemplate.mutateAsync(t.id))
                  : undefined
              }
            />
          ))
        )}
      </div>
      {infinite.hasMore && <div ref={infinite.sentinelRef} aria-hidden className="h-px shrink-0" />}

      <TemplateDetailsDrawer open={creating} onOpenChange={setCreating} onCreated={(id) => navigate(`/templates/${id}`)} />
    </div>
  )

  // -m-6 h-svh: the card pages' full-bleed frame.
  return isMobile ? <div className="flex h-[calc(100svh-96px)] flex-col">{panel}</div> : <div className="-m-6 h-svh">{panel}</div>
}
