import { useEffect, useRef, useState } from 'react'
import { CalendarClock, CalendarPlus, CloudOff, ExternalLink, RotateCcw, ScrollText, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { notifyError } from '@/lib/notify'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { PageLoading } from '@/components/shared/page-loading'
import { Ribbon, RibbonButton, RibbonGroup } from '@/components/shared/ribbon'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { ColumnHeading, ColumnTextFilter } from '@/components/documents/column-filter'
import { FileTypeIcon } from '@/components/documents/file-type-icon'
import { DisposeDrawer, ExtendRetentionDrawer } from '@/components/documents/retention-drawers'
import { useDocumentDisposals, useDocumentRegister, useRetentionActions } from '@/hooks/use-documents'
import { getRegisterDocumentUrl, type RegisterDocument } from '@/lib/api/documents'
import { fileFormat } from '@/lib/file-format'
import { formatDate, formatDateTime } from '@/lib/format'
import { tr } from '@/lib/terms'

/** Rows per server batch. */
const BATCH = 40

const keyOf = (doc: Pick<RegisterDocument, 'record' | 'id'>) => `${doc.record}-${doc.id}`

// Asks for the next batch as the scroll nears the end of the list.
function useLoadMore(
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown },
  loaded: number,
) {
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
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, loaded])
  return { scrollRef, sentinelRef }
}

const TABLE = 'w-full table-fixed border-separate border-spacing-0 text-left [&_tbody_tr:last-child>td]:border-b'

function Truncated({ children }: { children: string }) {
  return (
    <span className="block truncate" title={children}>
      {children}
    </span>
  )
}

/** The permanent record of what was destroyed, why and by whom. */
function DisposalRecord({ search, onSearch }: { search: string; onSearch: (value: string) => void }) {
  const query = useDocumentDisposals(search, BATCH)
  const disposals = (query.data?.pages ?? []).flatMap((p) => p.disposals)
  const { scrollRef, sentinelRef } = useLoadMore(query, disposals.length)

  if (query.isLoading) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }
  if (query.isError && query.data === undefined) {
    return <EmptyState fill icon={CloudOff} title="Could not load the disposal record." hint="Check your connection and try again." />
  }
  if (disposals.length === 0 && !search) {
    return <EmptyState fill icon={ScrollText} title="Nothing has been disposed of yet." hint="Each file destroyed at the end of its retention is listed here for good." />
  }
  return (
    <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-auto">
      <table className={cn(TABLE, 'min-w-[1280px]')}>
        <thead>
          <tr>
            <th className={cn(TABLE_TH, 'w-[22%]')}>
              <ColumnHeading label="Name">
                <ColumnTextFilter label="Name" value={search} placeholder="Search Disposal Record" onChange={onSearch} />
              </ColumnHeading>
            </th>
            <th className={TABLE_TH}>{tr('Client')}</th>
            <th className={TABLE_TH}>Filed On</th>
            <th className={cn(TABLE_TH, 'w-[160px]')}>Document Category</th>
            <th className={cn(TABLE_TH, 'w-[84px]')}>Versions</th>
            <th className={cn(TABLE_TH, 'w-[124px]')}>Retained Until</th>
            <th className={cn(TABLE_TH, 'w-[140px]')}>Disposed</th>
            <th className={cn(TABLE_TH, 'w-[150px]')}>Disposed By</th>
            <th className={cn(TABLE_TH, 'w-[20%]')}>Reason</th>
          </tr>
        </thead>
        <tbody className={cn('transition-opacity', query.isPlaceholderData && 'opacity-50')}>
          {disposals.length === 0 && (
            <tr>
              <td className={TABLE_EMPTY} colSpan={9}>
                No disposals match your search.
              </td>
            </tr>
          )}
          {disposals.map((d) => (
            <tr key={d.id} className={cn(TABLE_TR, 'h-row')}>
              <td className={TABLE_TD}>
                <Truncated>{d.fileName}</Truncated>
              </td>
              <td className={TABLE_TD}>
                <Truncated>{d.clientName}</Truncated>
              </td>
              <td className={TABLE_TD}>
                <Truncated>{d.record === 'client' ? tr('Client Documents') : d.recordName}</Truncated>
              </td>
              <td className={TABLE_TD}>
                <Truncated>{d.documentType}</Truncated>
              </td>
              <td className={TABLE_TD}>{d.versions}</td>
              <td className={TABLE_TD}>{formatDate(d.retainedUntil)}</td>
              <td className={TABLE_TD}>{formatDateTime(d.disposedAtUtc)}</td>
              <td className={TABLE_TD}>
                <Truncated>{d.disposedByDisplayName}</Truncated>
              </td>
              <td className={TABLE_TD}>
                <Truncated>{d.reason}</Truncated>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {query.hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />}
      {query.isFetchingNextPage && (
        <div className="flex shrink-0 justify-center py-2">
          <Spinner />
        </div>
      )}
    </div>
  )
}

/**
 * The end of retention: the files whose retention has run out, to review and
 * either dispose of or keep longer, and the record of what was disposed of.
 */
export default function RetentionRoute() {
  const [view, setView] = useState<'due' | 'record'>('due')
  const [search, setSearch] = useState('')
  const [recordSearch, setRecordSearch] = useState('')
  const query = useDocumentRegister(
    { search, due: true, clientIds: [], records: [], types: [], statuses: [], workTypes: [], effective: '', approvalStates: [], kept: false },
    BATCH,
  )
  const documents = (query.data?.pages ?? []).flatMap((p) => p.documents)
  const { scrollRef, sentinelRef } = useLoadMore(query, documents.length)

  // The files the ribbon acts on. One that has left the list no longer counts.
  const [pickedKeys, setPickedKeys] = useState<string[]>([])
  const picked = view === 'due' ? documents.filter((d) => pickedKeys.includes(keyOf(d))) : []
  const toggle = (doc: RegisterDocument) =>
    setPickedKeys((keys) => (keys.includes(keyOf(doc)) ? keys.filter((k) => k !== keyOf(doc)) : [...keys, keyOf(doc)]))

  const { dispose, extend } = useRetentionActions()
  // What each drawer is open on, kept while it slides away.
  const [disposing, setDisposing] = useState<RegisterDocument[] | null>(null)
  const [extending, setExtending] = useState<RegisterDocument[] | null>(null)
  const lastFiles = useRef<RegisterDocument[]>([])
  if (disposing ?? extending) lastFiles.current = (disposing ?? extending) as RegisterDocument[]
  // The reason given, waiting on the last confirmation.
  const [reason, setReason] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  async function openFile(doc: RegisterDocument) {
    try {
      // A signed URL, good for a minute: the buckets are private.
      window.open((await getRegisterDocumentUrl(doc.record, doc.id)).url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to open that document.')
    }
  }

  const searching = view === 'due' ? !!search : !!recordSearch

  if (query.isLoading) return <PageLoading />

  return (
    // -m-6 cancels the shell's padding so the page runs to its edges.
    <div className="-m-6 h-svh">
      <div className="flex h-full flex-col">
        <Ribbon label="Retention commands" className="rounded-none border-x-0 border-t-0 py-3">
          <RibbonGroup label="View">
            <RibbonButton icon={CalendarClock} label="Due for Disposal" active={view === 'due'} onClick={() => setView('due')} />
            <RibbonButton icon={ScrollText} label="Disposal Record" active={view === 'record'} onClick={() => setView('record')} />
          </RibbonGroup>
          {/* What a review ends in, for the files picked. */}
          <RibbonGroup label="File">
            <RibbonButton icon={ExternalLink} label="Open" disabled={picked.length !== 1} onClick={() => void openFile(picked[0])} />
            <RibbonButton icon={Trash2} label="Dispose" disabled={picked.length === 0} onClick={() => setDisposing(picked)} />
            <RibbonButton icon={CalendarPlus} label="Extend Retention" disabled={picked.length === 0} onClick={() => setExtending(picked)} />
          </RibbonGroup>
          <RibbonGroup label="Filter">
            <RibbonButton
              icon={RotateCcw}
              label="Clear Filter"
              disabled={!searching}
              onClick={() => (view === 'due' ? setSearch('') : setRecordSearch(''))}
            />
          </RibbonGroup>
        </Ribbon>

        {view === 'record' ? (
          <DisposalRecord search={recordSearch} onSearch={setRecordSearch} />
        ) : query.isError && query.data === undefined ? (
          // A failed fetch is not an empty list.
          <EmptyState fill icon={CloudOff} title="Could not load the files due for disposal." hint="Check your connection and try again." />
        ) : documents.length === 0 && !search ? (
          <EmptyState
            fill
            icon={CalendarClock}
            title="Nothing is due for disposal."
            hint="A file appears here once its retention period has passed, unless it is on hold."
          />
        ) : (
          <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-auto">
            <table className={cn(TABLE, 'min-w-[1060px]')}>
              <thead>
                <tr>
                  <th className={cn(TABLE_TH, 'w-[30%]')}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Checkbox
                        aria-label="Select every file"
                        checked={documents.length > 0 && picked.length === documents.length}
                        onCheckedChange={(on) => setPickedKeys(on ? documents.map(keyOf) : [])}
                      />
                      <span className="min-w-0 flex-1">
                        <ColumnHeading label="Name">
                          <ColumnTextFilter label="Name" value={search} placeholder="Search Files Due" onChange={setSearch} />
                        </ColumnHeading>
                      </span>
                    </span>
                  </th>
                  <th className={TABLE_TH}>{tr('Client')}</th>
                  <th className={TABLE_TH}>Filed On</th>
                  <th className={cn(TABLE_TH, 'w-[190px]')}>Document Category</th>
                  <th className={cn(TABLE_TH, 'w-[136px]')}>Retained Until</th>
                  <th className={cn(TABLE_TH, 'w-[160px]')}>Uploaded By</th>
                </tr>
              </thead>
              {/* Dimmed while it still shows the last search. */}
              <tbody className={cn('transition-opacity', query.isPlaceholderData && 'opacity-50')}>
                {documents.length === 0 && (
                  <tr>
                    <td className={TABLE_EMPTY} colSpan={6}>
                      No files due for disposal match your search.
                    </td>
                  </tr>
                )}
                {documents.map((doc) => {
                  const on = pickedKeys.includes(keyOf(doc))
                  return (
                    <tr
                      key={keyOf(doc)}
                      aria-selected={on}
                      onClick={() => toggle(doc)}
                      onDoubleClick={() => void openFile(doc)}
                      className={cn(TABLE_TR, 'h-row cursor-pointer', on && 'bg-row-hover')}
                    >
                      <td className={TABLE_TD}>
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Checkbox
                            aria-label={`Select ${doc.fileName}`}
                            checked={on}
                            // The row's own click already toggles it.
                            onClick={(e) => e.stopPropagation()}
                            onCheckedChange={() => toggle(doc)}
                          />
                          <FileTypeIcon format={fileFormat(doc.contentType)} />
                          <span className="min-w-0 flex-1 truncate" title={doc.fileName}>
                            {doc.fileName}
                          </span>
                        </span>
                      </td>
                      <td className={TABLE_TD}>
                        <Truncated>{doc.clientName}</Truncated>
                      </td>
                      <td className={TABLE_TD}>
                        <Truncated>{doc.record === 'client' ? tr('Client Documents') : doc.recordName}</Truncated>
                      </td>
                      <td className={TABLE_TD}>
                        <Truncated>{doc.documentType}</Truncated>
                      </td>
                      <td className={TABLE_TD}>{formatDate(doc.retainUntil)}</td>
                      <td className={TABLE_TD}>
                        <Truncated>{doc.uploadedByDisplayName}</Truncated>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {query.hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />}
            {query.isFetchingNextPage && (
              <div className="flex shrink-0 justify-center py-2">
                <Spinner />
              </div>
            )}
          </div>
        )}
      </div>

      <DisposeDrawer
        open={!!disposing}
        onOpenChange={(next) => !next && setDisposing(null)}
        files={disposing ?? lastFiles.current}
        saving={working}
        onDispose={setReason}
      />

      <ExtendRetentionDrawer
        open={!!extending}
        onOpenChange={(next) => !next && setExtending(null)}
        files={extending ?? lastFiles.current}
        saving={extend.isPending}
        onExtend={async (retainUntil) => {
          if (!extending) return
          // Each on its own, so one refusal doesn't stop the rest; the hook reports it.
          const results = await Promise.allSettled(extending.map((d) => extend.mutateAsync({ record: d.record, documentId: d.id, retainUntil })))
          if (results.every((r) => r.status === 'fulfilled')) setExtending(null)
          setPickedKeys([])
        }}
      />

      <ConfirmDialog
        open={reason !== null}
        onOpenChange={(next) => !next && setReason(null)}
        title={lastFiles.current.length > 1 ? 'Dispose of Documents' : 'Dispose of Document'}
        message={
          lastFiles.current.length > 1
            ? `Dispose of these ${lastFiles.current.length} documents for good, with every version? This can't be undone.`
            : `Dispose of "${lastFiles.current[0]?.fileName ?? ''}" for good, with every version? This can't be undone.`
        }
        confirmLabel="Dispose"
        pending={working}
        onConfirm={async () => {
          if (!disposing || reason === null) return
          setWorking(true)
          // Each on its own, so one refusal doesn't stop the rest; the hook reports it.
          const results = await Promise.allSettled(disposing.map((d) => dispose.mutateAsync({ record: d.record, documentId: d.id, reason })))
          setWorking(false)
          setReason(null)
          if (results.every((r) => r.status === 'fulfilled')) setDisposing(null)
          setPickedKeys([])
        }}
      />
    </div>
  )
}
