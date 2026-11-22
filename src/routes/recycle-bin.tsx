import { useEffect, useRef, useState } from 'react'
import { RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/spinner'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { PageLoading } from '@/components/shared/page-loading'
import { Ribbon, RibbonButton, RibbonGroup } from '@/components/shared/ribbon'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { ColumnHeading, ColumnTextFilter } from '@/components/documents/column-filter'
import { DocumentTree, useTreeLoading, type Place } from '@/components/documents/document-tree'
import { FileTypeIcon } from '@/components/documents/file-type-icon'
import { useBinActions, useDocumentFacets, useDocumentRegister } from '@/hooks/use-documents'
import { useTeamsOverview } from '@/hooks/use-teams'
import type { RegisterDocument } from '@/lib/api/documents'
import { fileFormat, fileSize } from '@/lib/file-format'
import { formatDateTime, formatInstantDate, localIsoDate } from '@/lib/format'
import { tr } from '@/lib/terms'

/** Files per server batch. */
const BATCH = 40

const keyOf = (doc: Pick<RegisterDocument, 'record' | 'id'>) => `${doc.record}-${doc.id}`

/**
 * The recycle bin: files that were removed, browsed by the client and
 * engagement they were filed on, to restore or delete for good.
 */
export default function RecycleBinRoute() {
  const facets = useDocumentFacets()
  const treeLoading = useTreeLoading()
  // How long the organisation keeps a removed file; null means until deleted by hand.
  const binDays = useTeamsOverview().data?.organisation.binRetentionDays ?? null
  const todayIso = localIsoDate()
  // A held or retained file is never deleted on its own.
  const deletesOn = (doc: RegisterDocument) => {
    if (doc.onHold || (doc.retainUntil && doc.retainUntil > todayIso)) return 'Kept'
    if (!binDays || !doc.archivedAtUtc) return '-'
    return formatInstantDate(new Date(new Date(doc.archivedAtUtc).getTime() + binDays * 24 * 60 * 60 * 1000).toISOString())
  }
  const [place, setPlace] = useState<Place>({})
  const [search, setSearch] = useState('')
  const query = useDocumentRegister(
    {
      search,
      removed: true,
      clientIds: place.client ? [place.client.id] : [],
      records: place.record ? [place.record.kind] : [],
      recordIds: place.record ? [place.record.id] : [],
      folderId: place.folder?.id,
      types: [],
      statuses: [],
      workTypes: [],
      effective: '',
      approvalStates: [],
      kept: false,
    },
    BATCH,
  )
  const documents = (query.data?.pages ?? []).flatMap((p) => p.documents)

  // The next batch is asked for as the scroll nears the end.
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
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

  const [picked, setPicked] = useState<string | null>(null)
  const selected = documents.find((d) => keyOf(d) === picked) ?? null
  const { restore, purge } = useBinActions()
  // Kept after closing, so the dialog keeps its wording while it fades.
  const [purging, setPurging] = useState<RegisterDocument | null>(null)
  const lastPurging = useRef<RegisterDocument | null>(null)
  if (purging) lastPurging.current = purging

  // The first load is one wait: the tree and the list arrive together.
  if (query.isLoading || facets.isLoading || treeLoading) return <PageLoading />

  return (
    // -m-6 cancels the shell's padding so the page runs to its edges.
    <div className="-m-6 h-svh">
      <div className="flex h-full flex-col">
        <Ribbon label="Recycle bin commands" className="rounded-none border-x-0 border-t-0 py-3">
          {/* What can be done with the file picked. */}
          <RibbonGroup label="File">
            <RibbonButton
              icon={Undo2}
              label="Restore"
              disabled={!selected || restore.isPending}
              onClick={() => selected && restore.mutate({ record: selected.record, id: selected.id })}
            />
            <RibbonButton icon={Trash2} label="Delete Permanently" disabled={!selected} onClick={() => selected && setPurging(selected)} />
          </RibbonGroup>
          <RibbonGroup label="Filter">
            <RibbonButton icon={RotateCcw} label="Clear Filter" disabled={!search} onClick={() => setSearch('')} />
          </RibbonGroup>
        </Ribbon>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <DocumentTree
            place={place}
            onPlace={(next) => {
              setPlace(next)
              setPicked(null)
            }}
            fallbackClients={facets.data?.clients ?? []}
          />

          <div className="flex min-w-0 flex-1 flex-col">
            {query.isLoading ? (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <Spinner className="size-6" />
              </div>
            ) : query.isError && query.data === undefined ? (
              // A failed fetch is not an empty bin.
              <EmptyState title="Could not load the recycle bin." hint="Check your connection and try again." />
            ) : (
              <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-auto">
                <table className="w-full min-w-[1140px] table-fixed border-separate border-spacing-0 text-left [&_tbody_tr:last-child>td]:border-b">
                  <thead>
                    <tr>
                      <th className={cn(TABLE_TH, 'w-[27%]')}>
                        <ColumnHeading label="Name">
                          <ColumnTextFilter label="Name" value={search} placeholder="Search Recycle Bin" onChange={setSearch} />
                        </ColumnHeading>
                      </th>
                      <th className={TABLE_TH}>{tr('Client')}</th>
                      <th className={TABLE_TH}>Filed On</th>
                      <th className={cn(TABLE_TH, 'w-[170px]')}>Document Category</th>
                      <th className={cn(TABLE_TH, 'w-[76px]')}>Size</th>
                      <th className={cn(TABLE_TH, 'w-[136px]')}>Removed</th>
                      <th className={cn(TABLE_TH, 'w-[150px]')}>Removed By</th>
                      {binDays && <th className={cn(TABLE_TH, 'w-[120px]')}>Deletes On</th>}
                    </tr>
                  </thead>
                  {/* Dimmed while it still shows the last place or search. */}
                  <tbody className={cn('transition-opacity', query.isPlaceholderData && 'opacity-50')}>
                    {documents.length === 0 && (
                      <tr>
                        <td className={TABLE_EMPTY} colSpan={binDays ? 8 : 7}>
                          {search ? 'No removed files match your search.' : 'Nothing has been removed here.'}
                        </td>
                      </tr>
                    )}
                    {documents.map((doc) => {
                      const filedOn = doc.record === 'client' ? tr('Client Documents') : doc.recordName
                      return (
                        <tr
                          key={keyOf(doc)}
                          aria-selected={keyOf(doc) === picked}
                          onClick={() => setPicked(keyOf(doc))}
                          className={cn(TABLE_TR, 'h-row cursor-pointer', keyOf(doc) === picked && 'bg-row-hover')}
                        >
                          <td className={TABLE_TD}>
                            <span className="flex min-w-0 items-center gap-2.5">
                              <FileTypeIcon format={fileFormat(doc.contentType)} />
                              <span className="min-w-0 flex-1 truncate" title={doc.fileName}>
                                {doc.fileName}
                              </span>
                            </span>
                          </td>
                          <td className={TABLE_TD}>
                            <span className="block truncate" title={doc.clientName}>
                              {doc.clientName}
                            </span>
                          </td>
                          <td className={TABLE_TD}>
                            <span className="block truncate" title={filedOn}>
                              {filedOn}
                            </span>
                          </td>
                          <td className={TABLE_TD}>
                            <span className="block truncate" title={doc.documentType}>
                              {doc.documentType}
                            </span>
                          </td>
                          <td className={TABLE_TD}>{fileSize(doc.sizeBytes)}</td>
                          <td className={TABLE_TD}>{formatDateTime(doc.archivedAtUtc)}</td>
                          <td className={TABLE_TD}>
                            <span className="block truncate" title={doc.archivedByDisplayName ?? undefined}>
                              {doc.archivedByDisplayName ?? '-'}
                            </span>
                          </td>
                          {binDays && <td className={TABLE_TD}>{deletesOn(doc)}</td>}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>

                {hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />}
                {isFetchingNextPage && (
                  <div className="flex shrink-0 justify-center py-2">
                    <Spinner />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!purging}
        onOpenChange={(open) => !open && setPurging(null)}
        title="Delete Permanently"
        message={`Delete "${(purging ?? lastPurging.current)?.fileName ?? ''}" for good? This can't be undone.`}
        confirmLabel="Delete"
        pending={purge.isPending}
        onConfirm={async () => {
          if (!purging) return
          try {
            await purge.mutateAsync({ record: purging.record, id: purging.id })
            setPurging(null)
          } catch {
            // Reported in place by the hook.
          }
        }}
      />
    </div>
  )
}
