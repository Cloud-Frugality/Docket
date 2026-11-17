import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { CirclePlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/shared/empty-state'
import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { CardFilterDrawer, FilterField } from '@/components/shared/filter-drawer'
import { DateRangeField } from '@/components/shared/date-fields'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { GeneratedDocumentCard } from '@/components/documents/generated-document-card'
import { NewDocumentDrawer } from '@/components/documents/new-document-drawer'
import { CLIENT_GRID, HEADER_ROW } from '@/components/clients/panel-shared'
import { useOrgModules } from '@/hooks/use-org-locale'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { useGeneratedDocumentFacets, useGeneratedDocuments } from '@/hooks/use-generated-documents'
import { usePermissions } from '@/hooks/use-permissions'
import { usePreferenceState } from '@/hooks/use-preference-state'
import { GENERATED_DOCUMENT_STATUSES, GENERATED_DOCUMENT_STATUS_LABELS } from '@/lib/constants'
import { PANEL_BUTTON_PRIMARY, PANEL_DIVIDER, PANEL_PADDING } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'

const GRID = cn(CLIENT_GRID, 'items-start')
/** Documents per server batch. */
const BATCH = 24

type Filters = {
  teamIds: string[]
  statuses: string[]
  clientIds: string[]
  engagementIds: string[]
  engagementTypeIds: string[]
  categoryIds: string[]
  authorIds: string[]
  from: string
  to: string
}
const NO_FILTERS: Filters = {
  teamIds: [],
  statuses: [],
  clientIds: [],
  engagementIds: [],
  engagementTypeIds: [],
  categoryIds: [],
  authorIds: [],
  from: '',
  to: '',
}
const LIST_KEYS = ['teamIds', 'statuses', 'clientIds', 'engagementIds', 'engagementTypeIds', 'categoryIds', 'authorIds'] as const
const anySet = (f: Filters) => LIST_KEYS.some((k) => f[k].length > 0) || !!f.from || !!f.to
const STATUS_OPTIONS = GENERATED_DOCUMENT_STATUSES.map((s) => ({ value: s, label: GENERATED_DOCUMENT_STATUS_LABELS[s] }))

/** The Documents page's generated half: documents made from templates, newest first. */
export function GeneratedDocumentsView({ toggle }: { toggle: ReactNode }) {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const [search, setSearch] = usePreferenceState('stencil-documents-generated-search', '')
  const [stored, setFilters] = usePreferenceState<Filters>('stencil-documents-generated-filters', NO_FILTERS)
  // A filter saved before a dimension existed lacks its key.
  // A filter can't stay applied once its field is switched off.
  const modules = useOrgModules()
  const filters: Filters = {
    ...NO_FILTERS,
    ...stored,
    ...(modules.clients ? {} : { clientIds: [] }),
    ...(modules.engagements ? {} : { engagementIds: [], engagementTypeIds: [] }),
  }
  const facets = useGeneratedDocumentFacets()
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(filters, setFilters, NO_FILTERS)
  const [creating, setCreating] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const query = useGeneratedDocuments({ search, ...filters }, BATCH)
  const documents = (query.data?.pages ?? []).flatMap((p) => p.documents)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = containerRef.current
    if (!sentinel || !root || !hasNextPage) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
      },
      { root, rootMargin: '0px 0px 240px 0px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, documents.length])
  const batchStartOf = (index: number) => Math.floor(index / BATCH) * BATCH

  const anyApplied = anySet(filters)
  const anyDraft = anySet({ ...NO_FILTERS, ...draft })
  // One multi-select per facet; a facet with nothing to pick from is left out.
  const facetSelect = (label: string, key: (typeof LIST_KEYS)[number], options: { value: string; label: string }[] | undefined, allLabel: string) =>
    (options?.length ?? 0) > 0 && (
      <FilterMultiSelect
        label={tr(label)}
        values={draft[key] ?? []}
        onChange={(v) => setDraft((d) => ({ ...d, [key]: v }))}
        options={options!}
        allLabel={tr(allLabel)}
      />
    )
  function clearFilters() {
    setSearch('')
    setFilters(NO_FILTERS)
  }

  return (
    <div className="-m-6 h-svh">
      <div ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-3 overflow-y-auto', PANEL_PADDING)}>
        <div className={GRID}>
          <div className={HEADER_ROW}>
            <PanelBreadcrumb crumbs={[{ label: 'All Documents' }]} />
            <span aria-hidden className={PANEL_DIVIDER} />
            {toggle}
            <CardFilterDrawer
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search Documents"
              filtered={anyApplied || !!search}
              onClear={clearFilters}
              open={drawerOpen}
              onOpenChange={setDrawerOpen}
              onApply={applyDraft}
              onDraftClear={clearDraft}
              draftFiltered={anyDraft}
            >
              {facetSelect('Team', 'teamIds', facets.data?.teams, 'All Teams')}
              {facetSelect('Status', 'statuses', STATUS_OPTIONS, 'All Statuses')}
              {modules.clients && facetSelect('Client', 'clientIds', facets.data?.clients, 'All Clients')}
              {modules.engagements && facetSelect('Engagement', 'engagementIds', facets.data?.engagements, 'All Engagements')}
              {modules.engagements && facetSelect('Engagement Type', 'engagementTypeIds', facets.data?.engagementTypes, 'All Types')}
              {facetSelect('Category', 'categoryIds', facets.data?.categories, 'All Categories')}
              {facetSelect('Author', 'authorIds', facets.data?.authors, 'All Authors')}
              <FilterField label="Started">
                <DateRangeField
                  id="documents-started"
                  from={draft.from ?? ''}
                  to={draft.to ?? ''}
                  onChange={(from, to) => setDraft((d) => ({ ...d, from, to }))}
                  placeholder="Any Date"
                  monthPicker={false}
                />
              </FilterField>
            </CardFilterDrawer>
            {can('Documents', 'write') && (
              <Button size="sm" className={cn(PANEL_BUTTON_PRIMARY, 'ml-auto')} onClick={() => setCreating(true)}>
                <CirclePlus size={14} />
                New Document
              </Button>
            )}
          </div>
        </div>

        <div className={GRID}>
          {query.isLoading ? (
            <div className="col-span-full flex justify-center py-16">
              <Spinner className="size-6" />
            </div>
          ) : query.isError && query.data === undefined ? (
            <EmptyState title="Could not load the documents." hint="Check your connection and try again." />
          ) : documents.length === 0 ? (
            anyApplied || search ? (
              <EmptyState
                title="No documents match your filters."
                action={
                  <Button variant="outline" className="text-body font-normal" onClick={clearFilters}>
                    Clear Filter
                  </Button>
                }
              />
            ) : (
              <EmptyState title="No documents yet." hint="Documents made from templates appear here." />
            )
          ) : (
            documents.map((doc, index) => (
              <GeneratedDocumentCard
                key={doc.id}
                doc={doc}
                enterDelayMs={Math.min(360, (index - batchStartOf(index)) * 60)}
                onOpen={() => navigate(`/documents/${doc.id}`)}
              />
            ))
          )}
        </div>

        {hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />}
        {isFetchingNextPage && (
          <div className="flex shrink-0 justify-center py-2">
            <Spinner />
          </div>
        )}
      </div>

      <NewDocumentDrawer open={creating} onOpenChange={setCreating} />
    </div>
  )
}

/** Generated or uploaded: which half of the Documents page shows. */
export function DocumentsViewToggle({ value, onChange }: { value: 'generated' | 'uploaded'; onChange: (v: 'generated' | 'uploaded') => void }) {
  return (
    <span role="group" aria-label="Which documents" className="flex h-8 shrink-0 items-center rounded-badge border border-border p-0.5">
      {(['generated', 'uploaded'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'h-full cursor-pointer rounded-badge px-4 text-button transition-colors',
            value === v ? 'bg-surface-raised text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {v === 'generated' ? 'Generated' : 'Uploaded'}
        </button>
      ))}
    </span>
  )
}
