import { useMemo, useState } from 'react'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer, type FilterOption } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { PersonCardSkeleton } from '@/components/shared/card-skeletons'
import { PersonCard } from '@/components/people/person-card'
import { InvitePersonButton, PersonDrawer } from '@/components/people/person-drawer'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { usePermissions } from '@/hooks/use-permissions'
import { useAccessRoles } from '@/hooks/use-access-roles'
import { useDeletePerson, usePeople, useResetPersonMfa, useSetPersonDisabled } from '@/hooks/use-people'
import { useInfiniteList } from '@/hooks/use-infinite-list'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { useCardRemoval } from '@/hooks/use-card-removal'
import { LOADING_CARDS } from '@/lib/constants'
import { CARD_GAP, PANEL_PADDING } from '@/lib/ui-classes'
import type { Person } from '@/types/entities'

const STATUS_OPTIONS: FilterOption[] = [
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled' },
]

// The card list's categorical filters, each a multi-select set, empty = all.
type PeopleFilters = { roleIds: string[]; statuses: string[] }
const NO_PEOPLE_FILTERS: PeopleFilters = { roleIds: [], statuses: [] }

// Users: everyone who may sign in, and their access. A person
// and their login are one thing, so this is also where people are invited,
// disabled and given roles.
export default function PeopleRoute() {
  const query = usePeople()
  const { can } = usePermissions()
  // Role names for the cards and the Role filter. Only a role reader may ask.
  const accessRoles = useAccessRoles(can('Users & Access Roles', 'read'))
  const roleNameById = useMemo(
    () => new Map((accessRoles.data ?? []).map((r) => [r.id, r.name])),
    [accessRoles.data],
  )

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<PeopleFilters>(NO_PEOPLE_FILTERS)

  const filtered = useMemo(
    () =>
      (query.data ?? [])
        .filter(
          (p) =>
            (filters.roleIds.length === 0 || p.roleIds.some((id) => filters.roleIds.includes(id))) &&
            (filters.statuses.length === 0 || filters.statuses.includes(p.status)) &&
            (!search.trim() ||
              `${p.firstName} ${p.lastName} ${p.email}`.toLowerCase().includes(search.toLowerCase())),
        )
        // A to Z by the name on the card; disabled
        // people sink behind active ones, as on every other card grid.
        .sort(
          (a, b) =>
            Number(a.status === 'disabled') - Number(b.status === 'disabled') ||
            `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
        ),
    [query.data, filters, search],
  )

  function toggle(id: string, on: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function clearFilters() {
    setSearch('')
    setFilters(NO_PEOPLE_FILTERS)
    setSelectedIds(new Set())
  }

  return (
    // -m-6 cancels the shell's padding so the pane runs to the page edges; it
    // re-adds the inset around its own content.
    <div className="-m-6 h-svh">
      <PeoplePanel
        people={filtered}
        // The unfiltered roster, only so the filter button can tell "no
        // people" from "no matches"; the second must keep its way out.
        empty={(query.data ?? []).length === 0}
        roleNameById={roleNameById}
        loading={query.isLoading}
        selectedIds={selectedIds}
        onToggle={toggle}
        search={search}
        onSearchChange={setSearch}
        filters={filters}
        onApplyFilters={setFilters}
        onClearFilters={clearFilters}
      />
    </div>
  )
}

function PeoplePanel({
  people,
  empty,
  roleNameById,
  loading,
  selectedIds,
  onToggle,
  search,
  onSearchChange,
  filters,
  onApplyFilters,
  onClearFilters,
}: {
  /** Already filtered and sorted by the route. */
  people: Person[]
  /** The roster itself is empty, not just this filtered view of it. */
  empty: boolean
  roleNameById: Map<string, string>
  loading: boolean
  selectedIds: Set<string>
  onToggle: (id: string, on: boolean) => void
  search: string
  onSearchChange: (v: string) => void
  /** The applied categorical filters. */
  filters: PeopleFilters
  /** Commit the drawer's draft. */
  onApplyFilters: (next: PeopleFilters) => void
  onClearFilters: () => void
}) {
  const setDisabled = useSetPersonDisabled()
  const deletePerson = useDeletePerson()
  const { removingIds, removeWithAnimation } = useCardRemoval()
  const [editingPerson, setEditingPerson] = useState<Person | null>(null)
  // Account actions (MFA reset, disable, delete) belong to a Users & Access
  // Roles writer; delete also needs Users delete. Absent otherwise.
  const { can } = usePermissions()
  const mayManageAccess = can('Users & Access Roles', 'write')
  const mayDelete = mayManageAccess && can('Users', 'delete')
  const resetMfa = useResetPersonMfa()
  const [mfaResetFor, setMfaResetFor] = useState<Person | null>(null)

  // The drawer edits a draft of the categorical filters; Apply commits it.
  // Search stays live.
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(filters, onApplyFilters, NO_PEOPLE_FILTERS)
  const anyApplied = Object.values(filters).some((a) => a.length > 0)
  const anyDraft = Object.values(draft).some((a) => a.length > 0)
  const roleOptions: FilterOption[] = [...roleNameById]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label))

  // Page size is whatever fits the panel.
  const { containerRef, gridRef, capacity } = useGridCapacity(8)
  // A screenful at a time, one short for the add slot.
  const infinite = useInfiniteList(
    people,
    Math.max(1, capacity - 1),
    containerRef,
    people.map((p) => p.id).join(','),
  )
  const pageItems = infinite.shown

  return (
    // 24px under the toolbar, as on every card page.
    <section ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-6 overflow-y-auto', PANEL_PADDING)}>
      <div className="header-after-cards @container flex items-center gap-2">
        {/* No heading: the rail already says which page this is. */}
        <div className="flex items-center gap-2">
          <InvitePersonButton />
          <CardFilterDrawer
            // Nothing to narrow. The unfiltered roster, so a filter that has
            // matched nothing keeps its own way out.
            disabled={empty}
            search={search}
            onSearchChange={onSearchChange}
            searchPlaceholder="Search Users"
            filtered={anyApplied || !!search}
            onClear={onClearFilters}
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            onApply={applyDraft}
            onDraftClear={clearDraft}
            draftFiltered={anyDraft}
          >
            {roleOptions.length > 0 && (
              <FilterMultiSelect label="Access Role" values={draft.roleIds} onChange={(v) => setDraft((d) => ({ ...d, roleIds: v }))} options={roleOptions} allLabel="All Roles" />
            )}
            <FilterMultiSelect label="Status" values={draft.statuses} onChange={(v) => setDraft((d) => ({ ...d, statuses: v }))} options={STATUS_OPTIONS} allLabel="All Statuses" />
          </CardFilterDrawer>
        </div>
      </div>

      <div
        ref={gridRef}
        className={cn('card-stagger-list grid items-start grid-cols-[repeat(auto-fill,minmax(182px,203px))]', CARD_GAP)}
      >
        {/* A settled empty list says whether it's an empty book or an empty
            filter result. */}
        {loading ? (
          // Same handful the clients grid loads with, never more than fits.
          Array.from({ length: Math.min(LOADING_CARDS, capacity) }).map((_, i) => (
            <PersonCardSkeleton key={i} />
          ))
        ) : pageItems.length === 0 ? (
          <EmptyState
            title="No users match your filters."
            hint="With no filters set, this means nobody has been invited yet. Use Invite User."
            action={
              <Button variant="outline" className="text-body font-normal" onClick={onClearFilters}>
                Clear Filter
              </Button>
            }
          />
        ) : (
          <>
            {/* First, not last: it is where the eye starts and it stays on
                screen. */}
            <InvitePersonButton asCard />
            {pageItems.map((person, index) => (
              <PersonCard
                key={person.id}
                enterDelayMs={infinite.enterDelay(index)}
                person={person}
                selected={selectedIds.has(person.id)}
                onSelectedChange={(v) => onToggle(person.id, v)}
                roleNames={person.roleIds.map((id) => roleNameById.get(id)).filter(Boolean).join(', ')}
                removing={removingIds.has(person.id)}
                onOpen={() => setEditingPerson(person)}
                onResetMfa={mayManageAccess ? () => setMfaResetFor(person) : undefined}
                // The hooks toast failures; a rejection reaching
                // removeWithAnimation skips the exit animation.
                onToggleDisabled={
                  mayManageAccess ? (next) => setDisabled.mutate({ id: person.id, isDisabled: next }) : undefined
                }
                onDelete={
                  mayDelete
                    ? () => removeWithAnimation(person.id, () => deletePerson.mutateAsync(person.id))
                    : undefined
                }
              />
            ))}
          </>
        )}
      </div>

      {/* What brings the next batch: an empty marker under the grid that the
          pane's own scroll brings into view. */}
      {infinite.hasMore && <div ref={infinite.sentinelRef} aria-hidden className="h-px shrink-0" />}

      <PersonDrawer
        open={!!editingPerson}
        onOpenChange={(next) => !next && setEditingPerson(null)}
        person={editingPerson ?? undefined}
      />

      {/* A lost authenticator: clearing the factors signs them out everywhere
          and the mandatory gate re-enrols them on next sign-in. */}
      <ConfirmDialog
        open={mfaResetFor !== null}
        onOpenChange={(next) => !next && setMfaResetFor(null)}
        title="Reset MFA"
        message={`Reset ${mfaResetFor ? `${mfaResetFor.firstName} ${mfaResetFor.lastName}` : 'this user'}'s authenticator? They will be signed out and have to register a new device on their next sign-in.`}
        confirmLabel="Reset"
        pending={resetMfa.isPending}
        onConfirm={() => {
          if (!mfaResetFor) return
          resetMfa.mutate(mfaResetFor.id, {
            onSuccess: () => setMfaResetFor(null),
          })
        }}
      />
    </section>
  )
}
