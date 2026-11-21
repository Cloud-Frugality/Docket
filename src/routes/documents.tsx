import { useEffect, useRef, useState } from 'react'
import {
  BriefcaseBusiness,
  Building2,
  Download,
  ExternalLink,
  Folder,
  FolderInput,
  FolderPen,
  FolderPlus,
  FolderX,
  History,
  Info,
  Lock,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/spinner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { CardFilterDrawer, FilterField, FilterSelect } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { FormSection, OVERLAY_SURFACE, ReadOnlyValue } from '@/components/shared/dialog-form'
import { DocumentDetailsDrawer, type DocumentSection } from '@/components/shared/document-details-drawer'
import { ACCEPTED_DOCUMENT_TYPES, acceptDocuments } from '@/components/shared/documents-field'
import { Ribbon, RibbonButton, RibbonGroup } from '@/components/shared/ribbon'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { DocumentTree, folderPaths, placeKey, type Place, type TreeAction } from '@/components/documents/document-tree'
import { FolderNameDrawer, MoveDocumentDrawer } from '@/components/documents/folder-drawers'
import { FileApprovalPanel } from '@/components/documents/file-approval-panel'
import { FileTypeIcon } from '@/components/documents/file-type-icon'
import { ColumnChoiceFilter, ColumnHeading, ColumnTextFilter } from '@/components/documents/column-filter'
import { toOptions } from '@/components/clients/panel-shared'
import { ClientDialog } from '@/components/clients/create-client-dialog'
import { EngagementDialog } from '@/components/engagements/create-engagement-dialog'
import { useCurrentTeam } from '@/context/team-context'
import { useClients, useUploadClientDocument } from '@/hooks/use-clients'
import {
  useDocumentFacets,
  useDocumentFolders,
  useDocumentRegister,
  useDocumentVersions,
  useFileApprovalActions,
  useFolderActions,
  useRemoveRegisterDocument,
  useUpdateRegisterDocument,
} from '@/hooks/use-documents'
import { useDraftFilters } from '@/hooks/use-draft-filters'
import { useAllEngagements, useUploadEngagementDocument } from '@/hooks/use-engagements'
import { usePermissions } from '@/hooks/use-permissions'
import { usePreferenceState } from '@/hooks/use-preference-state'
import { getRegisterDocumentUrl, type EffectiveFilter, type RegisterDocument, type RegisterRecord } from '@/lib/api/documents'
import { APPROVAL_STATES, APPROVAL_STATE_LABELS, DOCUMENT_RECORD_LABEL, DOCUMENT_STATUSES, type DocumentStatus } from '@/lib/document-types'
import { fileFormat, fileSize } from '@/lib/file-format'
import { formatDate, formatDateTime, localIsoDate } from '@/lib/format'
import { tr } from '@/lib/terms'
import { CHIP, CHIP_TONE } from '@/lib/ui-classes'

/** Files per server batch. */
const BATCH = 40

const APPROVAL_OPTIONS = APPROVAL_STATES.map((s) => ({ value: s, label: APPROVAL_STATE_LABELS[s] }))
const KEPT_OPTIONS = [{ value: 'true', label: 'On Hold or Retained' }]
const EFFECTIVE_OPTIONS = [
  { value: 'in_force', label: 'In Force Today' },
  { value: 'expiring', label: 'Expiring in 60 Days' },
  { value: 'expired', label: 'Expired' },
]

// Which client, record and folder come from the tree, so the filter drawer
// only narrows within it.
type Filters = {
  types: string[]
  statuses: string[]
  workTypes: string[]
  uploaderIds: string[]
  effective: EffectiveFilter
  approvalStates: string[]
  kept: boolean
}
const NO_FILTERS: Filters = { types: [], statuses: [], workTypes: [], uploaderIds: [], effective: '', approvalStates: [], kept: false }

// Colour says where a file stands at a glance: amber while it waits, red when
// sent back, green once signed, blue when final, plain for a draft.
function statusTone(doc: RegisterDocument) {
  if (doc.approvalState === 'pending') return CHIP_TONE.warning
  if (doc.approvalState === 'sent_back') return CHIP_TONE.error
  if (doc.status === 'Signed') return CHIP_TONE.success
  return doc.status === 'Final' ? CHIP_TONE.info : CHIP_TONE.neutral
}

const keyOf = (doc: Pick<RegisterDocument, 'record' | 'id'>) => `${doc.record}-${doc.id}`

/**
 * Every engagement and client file, browsed by where it is filed: clients
 * down the left, then each one's own files and engagements and the folders
 * made on them, and the files of the place picked on the right.
 */
export default function DocumentsRoute() {
  const { can } = usePermissions()
  const mayEdit = can('Documents', 'write')
  // A file is added to or removed from a record by whoever may change that record.
  const mayChange = (record: RegisterRecord) => can(record === 'client' ? 'Clients' : 'Engagements', 'write')
  const facets = useDocumentFacets()
  const [place, setPlace] = useState<Place>({})

  // The client and engagement the tree stands on, for the ribbon to open or add to.
  const { teams, isGlobalAdmin } = useCurrentTeam()
  const mayReadClients = can('Clients', 'read')
  const mayReadEngagements = can('Engagements', 'read')
  const clients = useClients(mayReadClients)
  const placeClient = clients.data?.find((c) => c.id === place.client?.id)
  // The tree's own list, so nothing here waits on a second request.
  const engagements = useAllEngagements(mayReadEngagements)
  const placeEngagement =
    place.record?.kind === 'engagement' ? engagements.data?.find((e) => e.id === place.record?.id) : undefined
  // The mode outlives the drawer closing, so its content stays through the animation.
  const [clientDrawer, setClientDrawer] = useState<{ open: boolean; mode: 'new' | 'open' }>({ open: false, mode: 'new' })
  const [engagementDrawer, setEngagementDrawer] = useState<{ open: boolean; mode: 'new' | 'open' }>({ open: false, mode: 'new' })
  // The tree's own menus: each goes to its row first, so the drawer opens on it.
  function treeActions(at: Place): TreeAction[] {
    const on = (icon: LucideIcon, label: string, run: () => void) => ({
      icon,
      label,
      onSelect: () => {
        setPlace(at)
        setPicked(null)
        run()
      },
    })
    // A new engagement needs a team to own it.
    const newEngagement = can('Engagements', 'write') && (isGlobalAdmin || teams.length > 0)
    if (!at.client) return can('Clients', 'write') ? [on(Plus, tr('New Client'), () => setClientDrawer({ open: true, mode: 'new' }))] : []
    if (!at.record) {
      return [
        ...(newEngagement ? [on(Plus, tr('New Engagement'), () => setEngagementDrawer({ open: true, mode: 'new' }))] : []),
        ...(mayReadClients ? [on(Building2, tr('Open Client'), () => setClientDrawer({ open: true, mode: 'open' }))] : []),
      ]
    }
    if (at.record.kind === 'engagement' && !at.folder && mayReadEngagements) {
      return [on(BriefcaseBusiness, tr('Open Engagement'), () => setEngagementDrawer({ open: true, mode: 'open' }))]
    }
    return []
  }
  const [search, setSearch] = usePreferenceState('stencil-documents-search', '')
  const [filters, setFilters] = usePreferenceState<Filters>('stencil-documents-filters', NO_FILTERS)
  const { draft, setDraft, open: drawerOpen, setOpen: setDrawerOpen, clear: clearDraft, apply: applyDraft } =
    useDraftFilters(filters, setFilters, NO_FILTERS)

  // Filters saved by an older page carry keys this one no longer reads.
  const applied: Filters = {
    types: filters.types ?? [],
    statuses: filters.statuses ?? [],
    workTypes: filters.workTypes ?? [],
    uploaderIds: filters.uploaderIds ?? [],
    effective: filters.effective ?? '',
    approvalStates: filters.approvalStates ?? [],
    kept: !!filters.kept,
  }
  const query = useDocumentRegister(
    {
      search,
      ...applied,
      clientIds: place.client ? [place.client.id] : [],
      records: place.record ? [place.record.kind] : [],
      recordIds: place.record ? [place.record.id] : [],
      folderId: place.folder?.id,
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

  // The file the toolbar acts on. One that has left the list no longer counts.
  const [picked, setPicked] = useState<string | null>(null)
  const selected = documents.find((d) => keyOf(d) === picked) ?? null
  const todayIso = localIsoDate()

  // What the details drawer is open on: files being added to the folder's
  // record, or a stored file. The ref keeps it filled while it slides away.
  const [adding, setAdding] = useState<{ files: File[]; target: NonNullable<Place['record']>; folderId: string | null } | null>(null)
  const [open, setOpen] = useState<RegisterDocument | null>(null)
  // The section the drawer opens on, for the ribbon's Version History and Approval.
  const [section, setSection] = useState<DocumentSection>('details')
  function openAt(doc: RegisterDocument, at: DocumentSection) {
    setSection(at)
    setOpen(doc)
  }
  const lastDrawer = useRef<{ adding?: NonNullable<typeof adding>; doc?: RegisterDocument }>({})
  if (adding) lastDrawer.current = { adding }
  else if (open) lastDrawer.current = { doc: open }
  const drawer = lastDrawer.current
  const shown = drawer.doc ?? null
  const versions = useDocumentVersions(open?.record ?? null, open?.familyId ?? null)
  const update = useUpdateRegisterDocument()
  const remove = useRemoveRegisterDocument()
  const { submit } = useFileApprovalActions()
  const maySubmit = !!selected && (selected.approvalState === 'none' || selected.approvalState === 'sent_back')
  function changeStatus(doc: RegisterDocument, status: DocumentStatus) {
    // Refusals are reported in place by the hook.
    update.mutate({
      record: doc.record,
      documentId: doc.id,
      metadata: {
        documentType: doc.documentType,
        status,
        reference: doc.reference,
        effectiveFrom: doc.effectiveFrom,
        effectiveTo: doc.effectiveTo,
        note: doc.note,
      },
    })
  }
  const uploadToClient = useUploadClientDocument()
  const uploadToEngagement = useUploadEngagementDocument()
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<RegisterDocument | null>(null)
  const lastRemoving = useRef<RegisterDocument | null>(null)
  if (removing) lastRemoving.current = removing
  const fileInput = useRef<HTMLInputElement | null>(null)

  // Folders: making one where the tree stands, renaming or deleting the one
  // on show, and moving the file picked.
  const folderActions = useFolderActions()
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null)
  const [deletingFolder, setDeletingFolder] = useState(false)
  const [moving, setMoving] = useState<RegisterDocument | null>(null)
  const lastMoving = useRef<RegisterDocument | null>(null)
  if (moving) lastMoving.current = moving
  const moved = moving ?? lastMoving.current
  // What sits one level down from the place on show, listed above its files
  // the way the tree has them. Left out while searching or filtering, which
  // only ever narrows files.
  const placeFolders = useDocumentFolders(place.record?.kind ?? null, place.record?.id ?? null, !!place.record)
  const below: { name: string; place: Place }[] = !place.client
    ? (mayReadClients
        ? (clients.data ?? []).filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.clientName }))
        : (facets.data?.clients ?? [])
      )
        .map((c) => ({ name: c.name, place: { client: c } }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : !place.record
      ? [
          { name: tr('Client Documents'), place: { client: place.client, record: { kind: 'client' as const, id: place.client.id, name: place.client.name } } },
          ...(engagements.data ?? [])
            .filter((e) => e.clientId === place.client?.id)
            .map((e) => ({
            name: e.engagementName,
            place: { client: place.client, record: { kind: 'engagement' as const, id: e.id, name: e.engagementName } },
          })),
        ]
      : (placeFolders.data ?? [])
          .filter((f) => (f.parentId ?? null) === (place.folder?.id ?? null))
          .map((f) => ({
            name: f.name,
            place: {
              ...place,
              folder: { id: f.id, name: f.name, trail: place.folder ? [...place.folder.trail, { id: place.folder.id, name: place.folder.name }] : [] },
            },
          }))
  const moveFolders = useDocumentFolders(moved?.record ?? null, moved?.recordId ?? null, !!moving)
  const where = place.folder?.name ?? (place.record?.kind === 'client' ? tr('Client Documents') : place.record?.name) ?? ''
  // One step up from the folder on show.
  const above = (): Place => {
    const trail = place.folder?.trail ?? []
    const parent = trail[trail.length - 1]
    return { client: place.client, record: place.record, folder: parent && { ...parent, trail: trail.slice(0, -1) } }
  }

  async function fetchUrl(doc: Pick<RegisterDocument, 'record' | 'id'>) {
    try {
      // A signed URL, good for a minute: the buckets are private.
      return (await getRegisterDocumentUrl(doc.record, doc.id)).url
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to open that document.')
      return null
    }
  }
  async function openFile(doc: Pick<RegisterDocument, 'record' | 'id'>) {
    const url = await fetchUrl(doc)
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
  }
  async function downloadFile(doc: Pick<RegisterDocument, 'record' | 'id' | 'fileName'>) {
    const url = await fetchUrl(doc)
    if (!url) return
    // Storage sends the file as an attachment when asked, so it saves rather than opens.
    const link = new URL(url)
    link.searchParams.set('download', doc.fileName)
    const a = document.createElement('a')
    a.href = link.toString()
    a.click()
  }

  const anyApplied = Object.values(applied).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))
  const anyDraft = Object.values(draft).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))
  function clearFilters() {
    setSearch('')
    setFilters(NO_FILTERS)
  }

  const shownBelow = anyApplied || search ? [] : below
  const filedOn = (doc: RegisterDocument) => (doc.record === 'client' ? tr('The client') : doc.recordName)
  const kept = (doc: RegisterDocument) =>
    doc.onHold ? 'On hold' : doc.retainUntil && doc.retainUntil > todayIso ? `Kept until ${formatDate(doc.retainUntil)}` : null

  return (
    <div className="-m-6 h-svh">
      <div className="flex h-full flex-col">
        <Ribbon label="Document commands" className="rounded-none border-x-0 border-t-0 py-3">
          {/* Making things, which needs nothing picked. */}
          <RibbonGroup label="New">
            {mayEdit && (
              <RibbonButton
                icon={FolderPlus}
                label="New Folder"
                disabled={!place.record}
                title={place.record ? undefined : tr('Pick a client or an engagement to make a folder on.')}
                onClick={() => setNaming('new')}
              />
            )}
            {/* A file is filed on a client or an engagement, so one has to be picked first. */}
            <RibbonButton
              icon={Upload}
              label="Upload File"
              disabled={!place.record || !mayChange(place.record.kind)}
              title={place.record ? undefined : tr('Pick a client or an engagement to upload to.')}
              onClick={() => fileInput.current?.click()}
            />
          </RibbonGroup>
          {/* What can be done with the file picked. */}
          <RibbonGroup label="File">
            <RibbonButton icon={ExternalLink} label="Open" disabled={!selected} onClick={() => selected && void openFile(selected)} />
            <RibbonButton icon={Download} label="Download" disabled={!selected} onClick={() => selected && void downloadFile(selected)} />
            <RibbonButton icon={Info} label="Properties" disabled={!selected} onClick={() => selected && openAt(selected, 'details')} />
            <RibbonButton
              icon={History}
              label="Version History"
              disabled={!selected || selected.versionCount < 2}
              onClick={() => selected && openAt(selected, 'versions')}
            />
            {mayEdit && <RibbonButton icon={FolderInput} label="Move" disabled={!selected} onClick={() => selected && setMoving(selected)} />}
            <RibbonButton
              icon={Trash2}
              label="Delete"
              disabled={!selected || !mayChange(selected.record)}
              onClick={() => selected && setRemoving(selected)}
            />
          </RibbonGroup>
          <RibbonGroup label="Workflow">
            <RibbonButton
              icon={Send}
              label="Send for Approval"
              disabled={!maySubmit || submit.isPending}
              onClick={() => selected && submit.mutate({ record: selected.record, documentId: selected.id })}
            />
            <RibbonButton icon={ShieldCheck} label="Approval" disabled={!selected} onClick={() => selected && openAt(selected, 'approval')} />
            {mayEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <RibbonButton icon={Tag} label="Change Status" menu disabled={!selected || update.isPending} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className={cn('w-40 p-1', OVERLAY_SURFACE)}>
                  {DOCUMENT_STATUSES.filter((status) => status !== selected?.status).map((status) => (
                    <DropdownMenuItem key={status} className="cursor-pointer text-label" onSelect={() => selected && changeStatus(selected, status)}>
                      {status}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </RibbonGroup>
          {/* The folder on show. */}
          {mayEdit && (
            <RibbonGroup label="Folder">
              <RibbonButton icon={FolderPen} label="Rename Folder" disabled={!place.folder} onClick={() => setNaming('rename')} />
              <RibbonButton icon={FolderX} label="Delete Folder" disabled={!place.folder} onClick={() => setDeletingFolder(true)} />
            </RibbonGroup>
          )}
          <RibbonGroup label="Filter">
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
              trigger={
                // Only flips to Clear while closed, so the drawer keeps its content as it closes.
                (anyApplied || !!search) && !drawerOpen ? (
                  <RibbonButton icon={RotateCcw} label="Clear Filter" onClick={clearFilters} />
                ) : (
                  <RibbonButton icon={SlidersHorizontal} label="Filter Cards" onClick={() => setDrawerOpen(true)} />
                )
              }
            >
              <FilterMultiSelect
                label="Document Category"
                values={draft.types ?? []}
                onChange={(v) => setDraft((d) => ({ ...d, types: v }))}
                options={toOptions(facets.data?.types ?? [])}
                allLabel="All Categories"
              />
              <FilterMultiSelect
                label="Status"
                values={draft.statuses ?? []}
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
                values={draft.workTypes ?? []}
                onChange={(v) => setDraft((d) => ({ ...d, workTypes: v }))}
                options={toOptions(facets.data?.workTypes ?? [])}
                allLabel="All Work Types"
              />
              {/* "Which contracts are in force": signed contracts, purchase
                  orders and the like, by their effective dates. */}
              <FilterSelect
                label="Contract Window"
                value={draft.effective ?? ''}
                onValueChange={(v) => setDraft((d) => ({ ...d, effective: v as EffectiveFilter }))}
                options={EFFECTIVE_OPTIONS}
                allLabel="Any"
              />
            </CardFilterDrawer>
          </RibbonGroup>
        </Ribbon>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          accept={ACCEPTED_DOCUMENT_TYPES.join(',')}
          onChange={(e) => {
            const files = acceptDocuments(e.target.files)
            // Cleared so the same file can be picked again.
            e.target.value = ''
            if (files.length > 0 && place.record) setAdding({ files, target: place.record, folderId: place.folder?.id ?? null })
          }}
        />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <DocumentTree
            place={place}
            onPlace={(next) => {
              setPlace(next)
              setPicked(null)
            }}
            fallbackClients={facets.data?.clients ?? []}
            actions={treeActions}
          />

          <div className="flex min-w-0 flex-1 flex-col">

            {query.isLoading ? (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <Spinner className="size-6" />
              </div>
            ) : query.isError && query.data === undefined ? (
              // A failed fetch is not an empty folder.
              <EmptyState title="Could not load the documents." hint="Check your connection and try again." />
            ) : documents.length === 0 && shownBelow.length === 0 && !(anyApplied || search) ? (
              placeKey(place) === placeKey({}) ? (
                <EmptyState title="No documents yet." hint={tr('Files added to engagements and clients appear here.')} />
              ) : (
                <EmptyState title="Nothing is filed here yet." />
              )
            ) : (
              <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-auto">
                <table className="w-full min-w-[1060px] table-fixed border-separate border-spacing-0 text-left [&_tbody_tr:last-child>td]:border-b">
                    <thead>
                      <tr>
                        <th className={cn(TABLE_TH, 'w-[27%]')}>
                          <ColumnHeading label="Name">
                            <ColumnTextFilter label="Name" value={search} placeholder="Search Documents" onChange={setSearch} />
                          </ColumnHeading>
                        </th>
                        <th className={cn(TABLE_TH, 'w-[150px]')}>
                          <ColumnHeading label="Work Type">
                            <ColumnChoiceFilter
                              label="Work Type"
                              options={toOptions(facets.data?.workTypes ?? [])}
                              values={applied.workTypes}
                              onChange={(workTypes) => setFilters({ ...applied, workTypes })}
                            />
                          </ColumnHeading>
                        </th>
                        <th className={cn(TABLE_TH, 'w-[190px]')}>
                          <ColumnHeading label="Document Category">
                            <ColumnChoiceFilter
                              label="Document Category"
                              options={toOptions(facets.data?.types ?? [])}
                              values={applied.types}
                              onChange={(types) => setFilters({ ...applied, types })}
                            />
                          </ColumnHeading>
                        </th>
                        {/* Under a folder every file is filed in the same place. */}
                        {!place.record && <th className={cn(TABLE_TH, 'w-[170px]')}>Filed On</th>}
                        <th className={cn(TABLE_TH, 'w-[76px]')}>Size</th>
                        <th className={cn(TABLE_TH, 'w-[136px]')}>Created</th>
                        <th className={cn(TABLE_TH, 'w-[150px]')}>
                          <ColumnHeading label="Uploaded By">
                            <ColumnChoiceFilter
                              label="Uploaded By"
                              options={(facets.data?.uploaders ?? []).map((u) => ({ value: u.id, label: u.name }))}
                              values={applied.uploaderIds}
                              onChange={(uploaderIds) => setFilters({ ...applied, uploaderIds })}
                            />
                          </ColumnHeading>
                        </th>
                        <th className={cn(TABLE_TH, 'w-[170px]')}>
                          <ColumnHeading label="Status">
                            <ColumnChoiceFilter
                              label="Status"
                              options={toOptions(DOCUMENT_STATUSES)}
                              values={applied.statuses}
                              onChange={(statuses) => setFilters({ ...applied, statuses })}
                            />
                          </ColumnHeading>
                        </th>
                      </tr>
                    </thead>
                    {/* Dimmed while it still shows the last place or filter. */}
                    <tbody className={cn('transition-opacity', query.isPlaceholderData && 'opacity-50')}>
                      {shownBelow.map((item) => (
                        <tr
                          key={placeKey(item.place)}
                          onClick={() => {
                            setPlace(item.place)
                            setPicked(null)
                          }}
                          className={cn(TABLE_TR, 'h-row cursor-pointer')}
                        >
                          <td className={TABLE_TD} colSpan={place.record ? 7 : 8}>
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Folder size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                              <span className="min-w-0 flex-1 truncate" title={item.name}>
                                {item.name}
                              </span>
                            </span>
                          </td>
                        </tr>
                      ))}
                      {documents.length === 0 && shownBelow.length === 0 && (
                        <tr>
                          <td className={TABLE_EMPTY} colSpan={place.record ? 7 : 8}>
                            No documents match your filters.
                          </td>
                        </tr>
                      )}
                      {documents.map((doc) => {
                        const on = keyOf(doc) === picked
                        const keptNote = kept(doc)
                        return (
                          <tr
                            key={keyOf(doc)}
                            aria-selected={on}
                            onClick={() => setPicked(keyOf(doc))}
                            onDoubleClick={() => openAt(doc, 'details')}
                            className={cn(TABLE_TR, 'h-row cursor-pointer', on && 'bg-row-hover', doc.recordArchived && 'text-muted-foreground')}
                          >
                            <td className={TABLE_TD}>
                              <span className="flex min-w-0 items-center gap-2.5">
                                <FileTypeIcon format={fileFormat(doc.contentType)} />
                                <span className="min-w-0 flex-1 truncate" title={doc.fileName}>
                                  {doc.fileName}
                                </span>
                                {keptNote && (
                                  <span title={keptNote} className="shrink-0 text-muted-foreground">
                                    <Lock size={14} strokeWidth={1.5} aria-label={keptNote} />
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className={TABLE_TD}>
                              <span className="block truncate" title={doc.workType ?? undefined}>
                                {doc.workType ?? '-'}
                              </span>
                            </td>
                            <td className={TABLE_TD}>
                              <span className="block truncate" title={doc.documentType}>
                                {doc.documentType}
                              </span>
                            </td>
                            {!place.record && (
                              <td className={TABLE_TD}>
                                <span className="block truncate" title={`${doc.clientName}, ${filedOn(doc)}`}>
                                  {doc.record === 'client' ? doc.clientName : doc.recordName}
                                </span>
                              </td>
                            )}
                            <td className={TABLE_TD}>{fileSize(doc.sizeBytes)}</td>
                            <td className={TABLE_TD}>{formatDateTime(doc.createdAtUtc)}</td>
                            <td className={TABLE_TD}>
                              <span className="block truncate" title={doc.uploadedByDisplayName}>
                                {doc.uploadedByDisplayName}
                              </span>
                            </td>
                            <td className={TABLE_TD}>
                              {/* Where its approval stands says more than Draft or Final while it waits. */}
                              <span className={cn(CHIP, 'max-w-full', statusTone(doc))}>
                                <span className="truncate">
                                  {doc.approvalState === 'pending' || doc.approvalState === 'sent_back' ? APPROVAL_STATE_LABELS[doc.approvalState] : doc.status}
                                </span>
                              </span>
                            </td>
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

      {mayReadClients && (
        <ClientDialog
          open={clientDrawer.open}
          onOpenChange={(open) => setClientDrawer((d) => ({ ...d, open }))}
          client={clientDrawer.mode === 'open' ? placeClient : undefined}
        />
      )}
      {mayReadEngagements && (
        <EngagementDialog
          open={engagementDrawer.open}
          onOpenChange={(open) => setEngagementDrawer((d) => ({ ...d, open }))}
          clientId={place.client?.id ?? null}
          engagement={engagementDrawer.mode === 'open' ? placeEngagement : undefined}
        />
      )}

      <DocumentDetailsDrawer
        open={!!adding || !!open}
        onOpenChange={(next) => {
          if (next) return
          setAdding(null)
          setOpen(null)
        }}
        record={drawer.adding?.target.kind ?? shown?.record ?? 'engagement'}
        recordId={drawer.adding?.target.id ?? shown?.recordId}
        files={drawer.adding?.files}
        document={shown}
        readOnly={!!shown && !mayEdit}
        section={section}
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
                  <span className="truncate">{filedOn(shown)}</span>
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
        onDownload={() => (shown ? downloadFile(shown) : Promise.resolve())}
        onDownloadVersion={(id) => (shown ? openFile({ record: shown.record, id }) : Promise.resolve())}
        saving={saving || update.isPending}
        onSubmit={async (metadata) => {
          setSaving(true)
          try {
            if (adding) {
              const { files, target, folderId } = adding
              // allSettled so each upload finishes on its own and the hook reports each failure.
              await Promise.allSettled(
                files.map(async (file, i) => {
                  const { id } =
                    target.kind === 'client'
                      ? await uploadToClient.mutateAsync({ clientId: target.id, file, metadata: metadata[i] })
                      : await uploadToEngagement.mutateAsync({ engagementId: target.id, file, metadata: metadata[i] })
                  // A file lands on its record; this puts it in the folder it was added from.
                  if (folderId) await folderActions.move.mutateAsync({ record: target.kind, documentId: id, folderId })
                }),
              )
              setAdding(null)
            } else if (open) {
              await update.mutateAsync({ record: open.record, documentId: open.id, metadata: metadata[0] })
              setOpen(null)
            }
          } catch {
            // Reported in place by the hook.
          } finally {
            setSaving(false)
          }
        }}
      />

      <FolderNameDrawer
        open={!!naming}
        onOpenChange={(next) => !next && setNaming(null)}
        current={naming === 'rename' ? place.folder?.name : undefined}
        where={where}
        saving={folderActions.create.isPending || folderActions.rename.isPending}
        onSave={async (name) => {
          try {
            if (naming === 'rename' && place.folder) {
              await folderActions.rename.mutateAsync({ folderId: place.folder.id, name })
              setPlace({ ...place, folder: { ...place.folder, name } })
            } else if (place.record) {
              await folderActions.create.mutateAsync({ record: place.record.kind, recordId: place.record.id, parentId: place.folder?.id ?? null, name })
            }
            setNaming(null)
          } catch {
            // Reported in place by the hook.
          }
        }}
      />

      <MoveDocumentDrawer
        open={!!moving}
        onOpenChange={(next) => !next && setMoving(null)}
        fileName={moved?.fileName ?? ''}
        topLabel={moved ? (moved.record === 'client' ? tr('Client Documents') : moved.recordName) : ''}
        folders={folderPaths(moveFolders.data ?? [])}
        currentFolderId={moved?.folderId ?? null}
        loading={moveFolders.isLoading}
        saving={folderActions.move.isPending}
        onMove={async (folderId) => {
          if (!moving) return
          try {
            await folderActions.move.mutateAsync({ record: moving.record, documentId: moving.id, folderId })
            setMoving(null)
          } catch {
            // Reported in place by the hook.
          }
        }}
      />

      <ConfirmDialog
        open={deletingFolder}
        onOpenChange={setDeletingFolder}
        title="Delete Folder"
        message={`Delete the folder "${place.folder?.name ?? ''}"? Only an empty folder can be deleted.`}
        confirmLabel="Delete"
        pending={folderActions.remove.isPending}
        onConfirm={async () => {
          if (!place.folder) return
          try {
            await folderActions.remove.mutateAsync(place.folder.id)
            setDeletingFolder(false)
            setPlace(above())
          } catch {
            // Reported in place by the hook.
          }
        }}
      />

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(next) => !next && setRemoving(null)}
        title="Delete Document"
        message={`Delete "${(removing ?? lastRemoving.current)?.fileName ?? ''}"? It moves to Show Removed on its ${tr(
          (removing ?? lastRemoving.current)?.record === 'client' ? 'client' : 'engagement',
        )}, where it can be restored.`}
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!removing) return
          try {
            await remove.mutateAsync({ record: removing.record, id: removing.id })
            setRemoving(null)
          } catch {
            // Reported in place by the hook.
          }
        }}
      />
    </div>
  )
}
