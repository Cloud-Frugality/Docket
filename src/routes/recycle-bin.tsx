import { useEffect, useRef, useState } from 'react'
import { BriefcaseBusiness, File, Files, Folder, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/spinner'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { PageLoading } from '@/components/shared/page-loading'
import { Ribbon, RibbonButton, RibbonGroup } from '@/components/shared/ribbon'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { Checkbox } from '@/components/ui/checkbox'
import { ColumnChoiceFilter, ColumnHeading, ColumnTextFilter } from '@/components/documents/column-filter'
import { DocumentTree, holding, placeKey, type Place } from '@/components/documents/document-tree'
import { FileTypeIcon } from '@/components/documents/file-type-icon'
import { useBinActions, useBinTree, useDocumentFolders, useDocumentRegister } from '@/hooks/use-documents'
import { usePreferenceState } from '@/hooks/use-preference-state'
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
  // Only the places a removed file was filed on.
  const tree = useBinTree()
  // How long the organisation keeps a removed file; null means until deleted by hand.
  const binDays = useTeamsOverview().data?.organisation.binRetentionDays ?? null
  const todayIso = localIsoDate()
  // A held or retained file is never deleted on its own.
  const deletesOn = (doc: RegisterDocument) => {
    if (doc.onHold || (doc.retainUntil && doc.retainUntil > todayIso)) return 'Kept'
    if (!binDays || !doc.archivedAtUtc) return '-'
    return formatInstantDate(new Date(new Date(doc.archivedAtUtc).getTime() + binDays * 24 * 60 * 60 * 1000).toISOString())
  }
  const [storedPlace, setPlace] = useState<Place>({})
  // Back to everything once the last file of the place on show is restored or deleted.
  const place: Place = storedPlace.client && !tree.data?.clients.some((c) => c.id === storedPlace.client?.id) ? {} : storedPlace
  const [search, setSearch] = useState('')
  // The column headings' filters.
  const [types, setTypes] = useState<string[]>([])
  const [removedByIds, setRemovedByIds] = useState<string[]>([])
  const filtered = !!search || types.length > 0 || removedByIds.length > 0
  function clearFilters() {
    setSearch('')
    setTypes([])
    setRemovedByIds([])
  }
  // The Documents page's own choice: only what sits directly in the place on
  // show, or everything under it. Searching and filtering still reach everything.
  const [hereOnly, setHereOnly] = usePreferenceState('stencil-documents-here-only', false)
  const direct = hereOnly && !filtered
  // No file sits directly on All Clients or on a client.
  const noFiles = direct && !place.record
  const query = useDocumentRegister(
    {
      search,
      removed: true,
      clientIds: place.client ? [place.client.id] : [],
      records: place.record ? [place.record.kind] : [],
      recordIds: place.record ? [place.record.id] : [],
      folderId: place.folder?.id,
      direct,
      types,
      removedByIds,
      statuses: [],
      workTypes: [],
      effective: '',
      approvalStates: [],
      kept: false,
    },
    BATCH,
    !noFiles,
  )
  const documents = noFiles ? [] : (query.data?.pages ?? []).flatMap((p) => p.documents)

  // What sits one level down from the place on show, listed above its files
  // the way the tree has them. Left out while searching or filtering.
  const counts = tree.data?.counts
  const placeFolders = useDocumentFolders(place.record?.kind ?? null, place.record?.id ?? null, !!place.record)
  const placeClient = tree.data?.clients.find((c) => c.id === place.client?.id)
  const below: { name: string; place: Place; count: number }[] = filtered
    ? []
    : !place.client
      ? [...(tree.data?.clients ?? [])]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((c) => ({ name: c.name, place: { client: { id: c.id, name: c.name } }, count: counts?.clients[c.id] ?? 0 }))
      : !place.record
        ? [
            ...(placeClient?.canFile
              ? [{ name: tr('Client Documents'), kind: 'client' as const, id: place.client.id, recordName: place.client.name }]
              : []),
            ...(placeClient?.engagements ?? []).map((e) => ({ name: e.name, kind: 'engagement' as const, id: e.id, recordName: e.name })),
          ].map((r) => ({
            name: r.name,
            place: { client: place.client, record: { kind: r.kind, id: r.id, name: r.recordName } },
            count: counts?.records[`${r.kind}:${r.id}`] ?? 0,
          }))
        : holding(placeFolders.data ?? [], counts?.folders ?? {})
            .filter((f) => (f.parentId ?? null) === (place.folder?.id ?? null))
            .map((f) => ({
              name: f.name,
              count: counts?.folders?.[f.id] ?? 0,
              place: {
                ...place,
                folder: { id: f.id, name: f.name, trail: place.folder ? [...place.folder.trail, { id: place.folder.id, name: place.folder.name }] : [] },
              },
            }))

  // The next batch is asked for as the scroll nears the end.
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const { isFetchingNextPage, fetchNextPage } = query
  const hasNextPage = query.hasNextPage && !noFiles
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

  // The files the ribbon acts on, picked as on the Documents page: a plain
  // click picks one, Ctrl adds or drops one, Shift picks the run from the last one.
  const [pickedKeys, setPickedKeys] = useState<string[]>([])
  const anchor = useRef<string | null>(null)
  const selectedDocs = documents.filter((d) => pickedKeys.includes(keyOf(d)))
  function pick(doc: RegisterDocument, how: { toggle: boolean; range: boolean }) {
    const key = keyOf(doc)
    if (how.range && anchor.current) {
      const keys = documents.map(keyOf)
      const [from, to] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((a, b) => a - b)
      if (from >= 0) return setPickedKeys(keys.slice(from, to + 1))
    }
    anchor.current = key
    setPickedKeys((keys) => (how.toggle ? (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]) : [key]))
  }
  const allPicked = documents.length > 0 && selectedDocs.length === documents.length
  const { restore, purge } = useBinActions()
  // Kept after closing, so the dialog keeps its wording while it fades.
  const [purging, setPurging] = useState<RegisterDocument[] | null>(null)
  const lastPurging = useRef<RegisterDocument[]>([])
  if (purging) lastPurging.current = purging
  const toPurge = purging ?? lastPurging.current

  // The first load is one wait: the tree and the list arrive together.
  if (query.isLoading || tree.isLoading) return <PageLoading />
  // Nothing removed anywhere: say so, in place of an empty tree and an empty list.
  const empty = !!tree.data && tree.data.clients.length === 0

  return (
    // -m-6 cancels the shell's padding so the page runs to its edges.
    <div className="-m-6 h-svh">
      <div className="flex h-full flex-col">
        <Ribbon label="Recycle bin commands" className="rounded-none border-x-0 border-t-0 py-3">
          {/* What can be done with the files picked. */}
          <RibbonGroup label="File">
            <RibbonButton
              icon={Undo2}
              label="Restore"
              disabled={selectedDocs.length === 0 || restore.isPending}
              // Each on its own, so one refusal doesn't stop the rest; the hook reports it.
              onClick={() => void Promise.allSettled(selectedDocs.map((d) => restore.mutateAsync({ record: d.record, id: d.id })))}
            />
            <RibbonButton
              icon={Trash2}
              label="Delete Permanently"
              disabled={selectedDocs.length === 0}
              onClick={() => setPurging(selectedDocs)}
            />
          </RibbonGroup>
          <RibbonGroup label="Filter">
            {/* Named for what a click gives, as on the Documents page. */}
            <RibbonButton
              icon={hereOnly ? Files : File}
              label={hereOnly ? 'All Levels' : 'This Level Only'}
              title={hereOnly ? 'List every file under the place on show.' : 'List only the files directly in the place on show.'}
              onClick={() => {
                setHereOnly(!hereOnly)
                setPickedKeys([])
              }}
            />
            <RibbonButton icon={RotateCcw} label="Clear Filter" disabled={!filtered} onClick={clearFilters} />
          </RibbonGroup>
        </Ribbon>

        {empty ? (
          <EmptyState fill icon={Trash2} title="The recycle bin is empty." hint="Files you remove appear here, to restore or delete for good." />
        ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <DocumentTree
            place={place}
            onPlace={(next) => {
              setPlace(next)
              setPickedKeys([])
            }}
            fallbackClients={[]}
            targets={tree.data?.clients ?? []}
            counts={tree.data?.counts}
            allRow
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
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Checkbox
                            aria-label="Select every file"
                            checked={allPicked}
                            onCheckedChange={(on) => setPickedKeys(on ? documents.map(keyOf) : [])}
                          />
                          <span className="min-w-0 flex-1">
                            <ColumnHeading label="Name">
                              <ColumnTextFilter label="Name" value={search} placeholder="Search Recycle Bin" onChange={setSearch} />
                            </ColumnHeading>
                          </span>
                        </span>
                      </th>
                      <th className={TABLE_TH}>{tr('Client')}</th>
                      <th className={TABLE_TH}>Filed On</th>
                      <th className={cn(TABLE_TH, 'w-[190px]')}>
                        <ColumnHeading label="Document Category">
                          <ColumnChoiceFilter
                            label="Document Category"
                            options={(tree.data?.types ?? []).map((type) => ({ value: type, label: type }))}
                            values={types}
                            onChange={setTypes}
                          />
                        </ColumnHeading>
                      </th>
                      <th className={cn(TABLE_TH, 'w-[76px]')}>Size</th>
                      <th className={cn(TABLE_TH, 'w-[136px]')}>Removed</th>
                      <th className={cn(TABLE_TH, 'w-[150px]')}>
                        <ColumnHeading label="Removed By">
                          <ColumnChoiceFilter
                            label="Removed By"
                            options={(tree.data?.removers ?? []).map((p) => ({ value: p.id, label: p.name }))}
                            values={removedByIds}
                            onChange={setRemovedByIds}
                          />
                        </ColumnHeading>
                      </th>
                      {binDays && <th className={cn(TABLE_TH, 'w-[120px]')}>Deletes On</th>}
                    </tr>
                  </thead>
                  {/* Dimmed while it still shows the last place or search. */}
                  <tbody className={cn('transition-opacity', query.isPlaceholderData && !noFiles && 'opacity-50')}>
                    {below.map((item) => (
                      <tr
                        key={placeKey(item.place)}
                        onClick={() => {
                          setPlace(item.place)
                          setPickedKeys([])
                        }}
                        // Lights up under the pointer the way a tree row does.
                        className={cn(TABLE_TR, 'h-row cursor-pointer text-muted-foreground hover:text-foreground')}
                      >
                        <td className={TABLE_TD} colSpan={binDays ? 8 : 7}>
                          <span className="flex min-w-0 items-center gap-2.5">
                            {/* In line with the files' tick boxes. */}
                            <span aria-hidden className="size-4 shrink-0" />
                            {/* The same icon the tree gives it. */}
                            {item.place.record?.kind === 'engagement' && !item.place.folder ? (
                              <BriefcaseBusiness size={16} strokeWidth={1.5} className="shrink-0" />
                            ) : (
                              <Folder size={16} strokeWidth={1.5} className="shrink-0" />
                            )}
                            <span className="min-w-0 flex-1 truncate" title={item.name}>
                              {item.name} ({item.count})
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                    {documents.length === 0 && below.length === 0 && (
                      <tr>
                        <td className={TABLE_EMPTY} colSpan={binDays ? 8 : 7}>
                          {filtered ? 'No removed files match your filters.' : 'Nothing has been removed here.'}
                        </td>
                      </tr>
                    )}
                    {documents.map((doc) => {
                      const filedOn = doc.record === 'client' ? tr('Client Documents') : doc.recordName
                      const on = pickedKeys.includes(keyOf(doc))
                      return (
                        <tr
                          key={keyOf(doc)}
                          aria-selected={on}
                          onClick={(e) => pick(doc, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })}
                          className={cn(TABLE_TR, 'h-row cursor-pointer', on && 'bg-row-hover')}
                        >
                          <td className={TABLE_TD}>
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Checkbox
                                aria-label={`Select ${doc.fileName}`}
                                checked={on}
                                // The box adds or drops this one file, and never the row's own click.
                                onClick={(e) => e.stopPropagation()}
                                onCheckedChange={() => pick(doc, { toggle: true, range: false })}
                              />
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
        )}
      </div>

      <ConfirmDialog
        open={!!purging}
        onOpenChange={(open) => !open && setPurging(null)}
        title="Delete Permanently"
        message={
          toPurge.length === 1
            ? `Delete "${toPurge[0].fileName}" for good? This can't be undone.`
            : `Delete these ${toPurge.length} files for good? This can't be undone.`
        }
        confirmLabel="Delete"
        pending={purge.isPending}
        onConfirm={async () => {
          if (!purging) return
          // Each on its own, so one refusal doesn't stop the rest; the hook reports it.
          await Promise.allSettled(purging.map((d) => purge.mutateAsync({ record: d.record, id: d.id })))
          setPurging(null)
          setPickedKeys([])
        }}
      />
    </div>
  )
}
