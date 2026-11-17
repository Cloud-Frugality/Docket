import { useEffect, useMemo, useRef, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/shared/empty-state'
import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { CardFilterDrawer, FilterField, FilterSelect } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { FormSection, ReadOnlyValue } from '@/components/shared/dialog-form'
import { DocumentDetailsDrawer } from '@/components/shared/document-details-drawer'
import { DocumentCard } from '@/components/documents/document-card'
import { FileApprovalPanel } from '@/components/documents/file-approval-panel'
import { CLIENT_GRID, HEADER_ROW, toOptions } from '@/components/clients/panel-shared'
import { useDocumentFacets, useDocumentRegister, useDocumentVersions, useUpdateRegisterDocument } from '@/hooks/use-documents'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { useGridCapacity } from '@/hooks/use-grid-capacity'
import { usePermissions } from '@/hooks/use-permissions'
import { usePreferenceState } from '@/hooks/use-preference-state'
import { getRegisterDocumentUrl, type EffectiveFilter, type RegisterDocument } from '@/lib/api/documents'
import { APPROVAL_STATES, APPROVAL_STATE_LABELS, DOCUMENT_RECORD_LABEL, DOCUMENT_STATUSES } from '@/lib/document-types'
import { localIsoDate } from '@/lib/format'
import { PANEL_DIVIDER, PANEL_PADDING } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'

// Cards fold to their own heights (a file with a reference reads the same
// height as one without, but names wrap), so the grid does not stretch rows.
const DOCUMENT_GRID = cn(CLIENT_GRID, 'items-start')

/** Files per server batch. */
const BATCH = 24

const RECORD_OPTIONS = (['engagement', 'client'] as const).map((r) => ({
  value: r,
  label: DOCUMENT_RECORD_LABEL[r],
}))
const APPROVAL_OPTIONS = APPROVAL_STATES.map((s) => ({ value: s, label: APPROVAL_STATE_LABELS[s] }))
const KEPT_OPTIONS = [{ value: 'true', label: 'On Hold or Retained' }]
const EFFECTIVE_OPTIONS = [
  { value: 'in_force', label: 'In Force Today' },
  { value: 'expiring', label: 'Expiring in 60 Days' },
  { value: 'expired', label: 'Expired' },
]

type Filters = {
  records: string[]
  types: string[]
  statuses: string[]
  clientIds: string[]
  workTypes: string[]
  effective: EffectiveFilter
  approvalStates: string[]
  kept: boolean
}
const NO_FILTERS: Filters = { records: [], types: [], statuses: [], clientIds: [], workTypes: [], effective: '', approvalStates: [], kept: false }

/**
 * Every engagement and client file in one place, so a contract can be found
 * without knowing which record holds it, with where its approval stands.
 * Uploads, versions and removal stay on the owning record.
 */
export default function DocumentsRoute() {
  const { can } = usePermissions()
  const mayEdit = can('Documents', 'write')
  const facets = useDocumentFacets()
  const [search, setSearch] = usePreferenceState('stencil-documents-search', '')
  const [filters, setFilters] = usePreferenceState<Filters>('stencil-documents-filters', NO_FILTERS)
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(filters, setFilters, NO_FILTERS)
  const { containerRef, gridRef } = useGridCapacity<HTMLDivElement>(8)

  // The server sends a batch at a time and the next is asked for as the scroll
  // nears the end. A fixed batch rather than the measured capacity, so settling
  // the measurement never refetches the list.
  // Filters saved before approval existed lack the new keys.
  const query = useDocumentRegister({ search, ...NO_FILTERS, ...filters }, BATCH)
  const pages = query.data?.pages ?? []
  const documents = pages.flatMap((p) => p.documents)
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
  }, [containerRef, hasNextPage, isFetchingNextPage, fetchNextPage, documents.length])
  // Each batch rises in from its own first card, as a fresh grid does.
  const batchStartOf = (index: number) => Math.floor(index / BATCH) * BATCH

  const [open, setOpen] = useState<RegisterDocument | null>(null)
  const [lastOpen, setLastOpen] = useState<RegisterDocument | null>(null)
  if (open && open !== lastOpen) setLastOpen(open)
  const shown = open ?? lastOpen
  const versions = useDocumentVersions(open?.record ?? null, open?.familyId ?? null)
  const update = useUpdateRegisterDocument()
  const todayIso = localIsoDate()

  async function download(doc: Pick<RegisterDocument, 'record' | 'id'>) {
    try {
      // A signed URL, good for a minute: the buckets are private.
      const { url } = await getRegisterDocumentUrl(doc.record, doc.id)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to open that document.')
    }
  }

  const anyApplied = Object.entries(filters).some(([, v]) => (Array.isArray(v) ? v.length > 0 : !!v))
  const anyDraft = Object.entries(draft).some(([, v]) => (Array.isArray(v) ? v.length > 0 : !!v))
  function clearFilters() {
    setSearch('')
    setFilters(NO_FILTERS)
  }

  const clientOptions = useMemo(
    () => (facets.data?.clients ?? []).map((c) => ({ value: c.id, label: c.name })),
    [facets.data],
  )

  return (
    <div className="-m-6 h-svh">
      <div ref={containerRef} className={cn('scrollbar-slim flex h-full flex-col gap-3 overflow-y-auto', PANEL_PADDING)}>
        <div className={DOCUMENT_GRID}>
          <div className={HEADER_ROW}>
            <PanelBreadcrumb crumbs={[{ label: 'All Documents' }]} />
            <span aria-hidden className={PANEL_DIVIDER} />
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
              <FilterMultiSelect
                label="Filed On"
                values={draft.records}
                onChange={(v) => setDraft((d) => ({ ...d, records: v }))}
                options={RECORD_OPTIONS.map((o) => ({ ...o, label: tr(o.label) }))}
                allLabel="Everything"
              />
              <FilterMultiSelect
                label={tr('Client')}
                values={draft.clientIds}
                onChange={(v) => setDraft((d) => ({ ...d, clientIds: v }))}
                options={clientOptions}
                allLabel={tr('All Clients')}
              />
              <FilterMultiSelect
                label="Type"
                values={draft.types}
                onChange={(v) => setDraft((d) => ({ ...d, types: v }))}
                options={toOptions(facets.data?.types ?? [])}
                allLabel="All Types"
              />
              <FilterMultiSelect
                label="Status"
                values={draft.statuses}
                onChange={(v) => setDraft((d) => ({ ...d, statuses: v }))}
                options={toOptions(DOCUMENT_STATUSES)}
                allLabel="All Statuses"
              />
              <FilterMultiSelect
                label="Approval"
                values={draft.approvalStates ?? []}
                onChange={(v) => setDraft((d) => ({ ...d, approvalStates: v }))}
                options={APPROVAL_OPTIONS}
                allLabel="Any Approval"
              />
              <FilterSelect
                label="Hold and Retention"
                value={draft.kept ? 'true' : ''}
                onValueChange={(v) => setDraft((d) => ({ ...d, kept: v === 'true' }))}
                options={KEPT_OPTIONS}
                allLabel="Any"
              />
              <FilterMultiSelect
                label="Work Type"
                values={draft.workTypes}
                onChange={(v) => setDraft((d) => ({ ...d, workTypes: v }))}
                options={toOptions(facets.data?.workTypes ?? [])}
                allLabel="All Work Types"
              />
              {/* "Which contracts are in force": signed contracts, purchase
                  orders and the like, by their effective dates. */}
              <FilterSelect
                label="Contract Window"
                value={draft.effective}
                onValueChange={(v) => setDraft((d) => ({ ...d, effective: v as EffectiveFilter }))}
                options={EFFECTIVE_OPTIONS}
                allLabel="Any"
              />
            </CardFilterDrawer>
          </div>
        </div>

        <div ref={gridRef} className={DOCUMENT_GRID}>
          {query.isLoading ? (
            <div className="col-span-full flex justify-center py-16">
              <Spinner className="size-6" />
            </div>
          ) : query.isError && query.data === undefined ? (
            // A failed fetch is not an empty register.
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
              <EmptyState
                title="No documents yet."
                hint={tr('Files added to engagements and clients appear here.')}
              />
            )
          ) : (
            documents.map((doc, index) => (
              <DocumentCard
                key={`${doc.record}-${doc.id}`}
                enterDelayMs={Math.min(360, (index - batchStartOf(index)) * 60)}
                doc={doc}
                todayIso={todayIso}
                onOpen={() => setOpen(doc)}
                onDownload={() => void download(doc)}
              />
            ))
          )}
        </div>

        {/* What asks for the next batch: an empty marker under the grid. */}
        {hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />}
        {isFetchingNextPage && (
          <div className="flex shrink-0 justify-center py-2">
            <Spinner />
          </div>
        )}
      </div>

      <DocumentDetailsDrawer
        open={!!open}
        onOpenChange={(next) => !next && setOpen(null)}
        record={shown?.record ?? 'engagement'}
        recordId={shown?.recordId}
        document={shown}
        readOnly={!mayEdit}
        context={
          shown && (
            <>
              <FormSection label={tr('Client and Record')} />
              <FilterField label={tr('Client')}>
                <ReadOnlyValue>
                  <span className="truncate">{shown.clientName}</span>
                </ReadOnlyValue>
              </FilterField>
              <FilterField label={shown.record === 'client' ? 'Filed On' : tr(DOCUMENT_RECORD_LABEL[shown.record])}>
                <ReadOnlyValue>
                  <span className="truncate">{shown.record === 'client' ? tr('The client') : shown.recordName}</span>
                </ReadOnlyValue>
              </FilterField>
              {shown.workType && (
                <FilterField label="Work Type" className="col-span-2">
                  <ReadOnlyValue>{shown.workType}</ReadOnlyValue>
                </FilterField>
              )}
            </>
          )
        }
        approval={shown && <FileApprovalPanel record={shown.record} documentId={shown.id} />}
        versions={(versions.data ?? []).map((v) => ({
          id: v.id,
          version: v.version,
          fileName: v.fileName,
          status: v.status,
          uploadedByDisplayName: v.uploadedByDisplayName,
          createdAtUtc: v.createdAtUtc,
          removed: !!v.archivedAtUtc,
        }))}
        onDownloadVersion={(id) => (shown ? download({ record: shown.record, id }) : Promise.resolve())}
        saving={update.isPending}
        onSubmit={async (metadata) => {
          if (!shown) return
          try {
            await update.mutateAsync({ record: shown.record, documentId: shown.id, metadata: metadata[0] })
            setOpen(null)
          } catch {
            // Reported in place by the hook.
          }
        }}
      />
    </div>
  )
}
