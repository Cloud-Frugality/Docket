import { useEffect, useRef, useState } from 'react'
import {
  BriefcaseBusiness,
  Building2,
  CloudOff,
  Download,
  ExternalLink,
  File,
  Files,
  EyeOff,
  Folder,
  FolderArchive,
  FolderInput,
  FolderOpen,
  FolderPen,
  FolderPlus,
  FolderTree,
  FolderX,
  History,
  Info,
  LayoutGrid,
  List,
  Lock,
  Plus,
  RotateCcw,
  ScrollText,
  Send,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { PageLoading } from '@/components/shared/page-loading'
import { CardFilterDrawer, FilterField, FilterSelect } from '@/components/shared/filter-drawer'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { FormSection, OVERLAY_SURFACE, ReadOnlyValue } from '@/components/shared/dialog-form'
import { DocumentDetailsDrawer, type DocumentSection } from '@/components/shared/document-details-drawer'
import { acceptDocuments } from '@/components/shared/documents-field'
import { Ribbon, RIBBON_MENU, RIBBON_MENU_ITEM, RIBBON_MENU_OFFSET, RibbonButton, RibbonGroup, RibbonMenu } from '@/components/shared/ribbon'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { DocumentTree, FILE_DRAG_TYPE, placeKey, type Place, type TreeAction } from '@/components/documents/document-tree'
import { FolderNameDrawer } from '@/components/documents/folder-drawers'
import { MoveDialog } from '@/components/documents/move-dialog'
import { FileApprovalPanel } from '@/components/documents/file-approval-panel'
import { FileTypeIcon } from '@/components/documents/file-type-icon'
import { FileHistoryPanel } from '@/components/documents/file-history-panel'
import { AccessPanel, FolderAccessDrawer } from '@/components/documents/access-panel'
import { ColumnChoiceFilter, ColumnHeading, ColumnTextFilter } from '@/components/documents/column-filter'
import { toOptions } from '@/components/clients/panel-shared'
import { ClientDialog } from '@/components/clients/create-client-dialog'
import { EngagementDialog } from '@/components/engagements/create-engagement-dialog'
import { useCurrentTeam } from '@/context/team-context'
import { useClients, useUploadClientDocument } from '@/hooks/use-clients'
import {
  useApplyFolderTemplate,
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
import {
  getRegisterDocumentUrl,
  listAllDocumentFolders,
  listDocumentRegister,
  type EffectiveFilter,
  type RegisterDocument,
  type RegisterRecord,
} from '@/lib/api/documents'
import { foldersUnder, MAX_ZIP_FILES, zipPaths, zipRefusal } from '@/lib/document-zip'
import { readDropped } from '@/lib/dropped-files'
import { uploadAccept, uploadHint, uploadRefusal } from '@/lib/upload-rules'
import { useUploadRules } from '@/hooks/use-upload-rules'
import { APPROVAL_STATES, APPROVAL_STATE_LABELS, DOCUMENT_RECORD_LABEL, DOCUMENT_STATUSES, type DocumentStatus } from '@/lib/document-types'
import { fileFormat, fileSize } from '@/lib/file-format'
import { formatDate, formatDateTime, localIsoDate } from '@/lib/format'
import { tr } from '@/lib/terms'
import { CHIP, CHIP_TONE, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'

/** Files per server batch. */
const BATCH = 40
/** The most files one drop from the desktop adds, since each is listed for its category. */
const MAX_DROP_FILES = 100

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

// One tile of the icon view: a client, an engagement, a folder or a file.
const TILE =
  'relative flex cursor-pointer flex-col items-center gap-1.5 rounded-card border border-transparent p-2 text-center text-helper transition-colors hover:bg-row-hover'

/**
 * Every engagement and client file, browsed by where it is filed: clients
 * down the left, then each one's own files and engagements and the folders
 * made on them, and the files of the place picked on the right.
 */
export default function DocumentsRoute() {
  const { can, levelOf } = usePermissions()
  const mayEdit = can('Documents', 'write')
  // A file is added to or removed from a record by whoever may change that record.
  const mayChange = (record: RegisterRecord) => can(record === 'client' ? 'Clients' : 'Engagements', 'write')
  const facets = useDocumentFacets()

  // The client and engagement the tree stands on, for the ribbon to open or add to.
  const { teams, isGlobalAdmin } = useCurrentTeam()
  const mayReadClients = can('Clients', 'read')
  const mayReadEngagements = can('Engagements', 'read')
  const clients = useClients(mayReadClients)
  // The tree's own list, so nothing here waits on a second request.
  const engagements = useAllEngagements(mayReadEngagements)
  // The page opens where it was left, unless that client or engagement has since gone.
  const [storedPlace, setPlace] = usePreferenceState<Place>('stencil-documents-place', {})
  const placeGone =
    (mayReadClients && !!storedPlace.client && !!clients.data && !clients.data.some((c) => c.id === storedPlace.client?.id && !c.isArchived)) ||
    (mayReadEngagements &&
      storedPlace.record?.kind === 'engagement' &&
      !!engagements.data &&
      !engagements.data.some((e) => e.id === storedPlace.record?.id))
  const place: Place = placeGone ? {} : storedPlace
  const placeClient = clients.data?.find((c) => c.id === place.client?.id)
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
        setPickedKeys([])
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
  const anyApplied = Object.values(applied).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))
  // Lists only what sits directly in the place on show, not everything under
  // it. Searching and filtering still reach everything, or they would find
  // nothing from a client.
  const [hereOnly, setHereOnly] = usePreferenceState('stencil-documents-here-only', false)
  const direct = hereOnly && !place.shared && !search && !anyApplied
  // Rows with every column, or tiles to browse by.
  const [view, setView] = usePreferenceState<'list' | 'icons'>('stencil-documents-view', 'list')
  const icons = view === 'icons'
  // No file sits directly on All Clients or on a client.
  const noFiles = direct && !place.record
  const query = useDocumentRegister(
    {
      search,
      ...applied,
      clientIds: place.client ? [place.client.id] : [],
      records: place.record ? [place.record.kind] : [],
      recordIds: place.record ? [place.record.id] : [],
      folderId: place.folder?.id,
      direct,
      shared: !!place.shared,
    },
    BATCH,
    !noFiles,
  )
  const documents = noFiles ? [] : (query.data?.pages ?? []).flatMap((p) => p.documents)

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

  // The files the ribbon acts on. One that has left the list no longer counts.
  const [pickedKeys, setPickedKeys] = useState<string[]>([])
  // Where a Shift click's run starts.
  const anchor = useRef<string | null>(null)
  const selectedDocs = documents.filter((d) => pickedKeys.includes(keyOf(d)))
  // The commands that only make sense for one file need exactly one.
  const selected = selectedDocs.length === 1 ? selectedDocs[0] : null
  // A plain click picks one, Ctrl adds or drops one, Shift picks the run from the last one.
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
  const todayIso = localIsoDate()

  // What the details drawer is open on: files being added to the folder's
  // record, or a stored file. The ref keeps it filled while it slides away.
  const [adding, setAdding] = useState<{
    files: File[]
    target: NonNullable<Place['record']>
    folderId: string | null
    /** For a drop from the desktop: the folders each file sat in, to be made here. */
    folders?: string[][]
  } | null>(null)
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
  // Of the files picked, the ones that can go for approval now.
  const submittable = selectedDocs.filter((d) => d.approvalState === 'none' || d.approvalState === 'sent_back')
  const applyTemplate = useApplyFolderTemplate()
  const [folderAccess, setFolderAccess] = useState(false)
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
        custom: doc.custom,
      },
    })
  }
  const uploadToClient = useUploadClientDocument()
  const uploadToEngagement = useUploadEngagementDocument()
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState<RegisterDocument[] | null>(null)
  const lastRemoving = useRef<RegisterDocument[]>([])
  if (removing) lastRemoving.current = removing
  const removed = removing ?? lastRemoving.current
  const fileInput = useRef<HTMLInputElement | null>(null)

  // Folders: making one where the tree stands, renaming or deleting the one
  // on show, and moving the file picked.
  const folderActions = useFolderActions()
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null)
  const [deletingFolder, setDeletingFolder] = useState(false)
  const [moving, setMoving] = useState<RegisterDocument[] | null>(null)
  const lastMoving = useRef<RegisterDocument[]>([])
  if (moving) lastMoving.current = moving
  const movedAll = moving ?? lastMoving.current
  // One after another, so a refusal stops the rest and says which. False when one was refused.
  async function moveFiles(docs: RegisterDocument[], to: Place) {
    if (!to.record) return false
    try {
      for (const doc of docs) {
        await folderActions.move.mutateAsync({
          record: doc.record,
          documentId: doc.id,
          folderId: to.folder?.id ?? null,
          to: { record: to.record.kind, recordId: to.record.id },
        })
      }
      setPickedKeys([])
      return true
    } catch {
      // Reported in place by the hook.
      return false
    }
  }
  // Dragging a row to the tree moves it, and the rest of the rows picked when it is one of them.
  const dragged = useRef<RegisterDocument[]>([])
  const [dropping, setDropping] = useState<{ docs: RegisterDocument[]; to: Place } | null>(null)
  const lastDropping = useRef<typeof dropping>(null)
  if (dropping) lastDropping.current = dropping
  const dropped = dropping ?? lastDropping.current
  function dropOn(to: Place) {
    if (!to.record) return
    const docs = dragged.current.filter(
      (d) => d.record !== to.record?.kind || d.recordId !== to.record.id || (d.folderId ?? null) !== (to.folder?.id ?? null),
    )
    if (docs.length === 0) return
    // Leaving its client or engagement restarts a file's approval, so that is confirmed first.
    if (docs.some((d) => d.record !== to.record?.kind || d.recordId !== to.record.id)) setDropping({ docs, to })
    else void moveFiles(docs, to)
  }
  // What sits one level down from the place on show, listed above its files
  // the way the tree has them. Left out while searching or filtering, which
  // only ever narrows files.
  const placeFolders = useDocumentFolders(place.record?.kind ?? null, place.record?.id ?? null, !!place.record)
  // A remembered folder that has since been deleted or closed to this person: back to its record.
  const folderGone = !!place.folder && !!placeFolders.data && !placeFolders.data.some((f) => f.id === place.folder?.id)
  useEffect(() => {
    if (folderGone) setPlace((p) => ({ client: p.client, record: p.record }))
  }, [folderGone, setPlace])
  const counts = facets.data?.counts
  const below: { name: string; place: Place; restricted?: boolean; count: number }[] = place.shared
    ? // What is shared comes from anywhere, so there is nothing to step down into.
      []
    : !place.client
    ? (mayReadClients
        ? (clients.data ?? []).filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.clientName }))
        : (facets.data?.clients ?? [])
      )
        .map((c) => ({ name: c.name, place: { client: c }, count: counts?.clients[c.id] ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name))
    : !place.record
      ? [
          {
            name: tr('Client Documents'),
            count: counts?.records[`client:${place.client.id}`] ?? 0,
            place: { client: place.client, record: { kind: 'client' as const, id: place.client.id, name: place.client.name } },
          },
          ...(engagements.data ?? [])
            .filter((e) => e.clientId === place.client?.id)
            .map((e) => ({
            name: e.engagementName,
            count: counts?.records[`engagement:${e.id}`] ?? 0,
            place: { client: place.client, record: { kind: 'engagement' as const, id: e.id, name: e.engagementName } },
          })),
        ]
      : (placeFolders.data ?? [])
          .filter((f) => (f.parentId ?? null) === (place.folder?.id ?? null))
          .map((f) => ({
            name: f.name,
            count: f.files,
            restricted: f.restricted,
            place: {
              ...place,
              folder: { id: f.id, name: f.name, trail: place.folder ? [...place.folder.trail, { id: place.folder.id, name: place.folder.name }] : [] },
            },
          }))
  const where = place.folder?.name ?? (place.record?.kind === 'client' ? tr('Client Documents') : place.record?.name) ?? ''
  // One step up from the folder on show.
  const above = (): Place => {
    const trail = place.folder?.trail ?? []
    const parent = trail[trail.length - 1]
    return { client: place.client, record: place.record, folder: parent && { ...parent, trail: trail.slice(0, -1) } }
  }

  // Files and whole folders dropped from the desktop go to the place on show.
  const uploadRules = useUploadRules()
  const [desktopOver, setDesktopOver] = useState(false)
  const mayDropHere = !!place.record && mayChange(place.record.kind)
  async function dropFromDesktop(items: DataTransferItemList) {
    if (!place.record) return
    const target = place.record
    const folderId = place.folder?.id ?? null
    const dropped = await readDropped(items)
    const taken = dropped.filter((d) => uploadRefusal(d.file, uploadRules) === null)
    // One line for the lot, not one for each file in a big folder.
    if (taken.length < dropped.length) {
      notifyError(`${dropped.length - taken.length} of ${dropped.length} files were left out. Files must be ${uploadHint(uploadRules)}`)
    }
    if (taken.length > MAX_DROP_FILES) return notifyError(`Up to ${MAX_DROP_FILES} files can be added at once, and this is ${taken.length}.`)
    if (taken.length > 0) setAdding({ files: taken.map((d) => d.file), target, folderId, folders: taken.map((d) => d.folders) })
  }
  // Makes the dropped folders under the place, reusing any of the same name,
  // and says which folder each file goes into.
  async function makeFolders(target: NonNullable<Place['record']>, baseId: string | null, paths: string[][]) {
    const keyOfFolder = (parentId: string | null, name: string) => `${parentId ?? ''}|${name.toLowerCase()}`
    const ids = new Map<string, string | null>((placeFolders.data ?? []).map((f) => [keyOfFolder(f.parentId, f.name), f.id]))
    const into: (string | null)[] = []
    for (const path of paths) {
      let parent = baseId
      for (const name of path) {
        const key = keyOfFolder(parent, name)
        if (!ids.has(key)) {
          try {
            ids.set(key, (await folderActions.create.mutateAsync({ record: target.kind, recordId: target.id, parentId: parent, name })).id)
          } catch {
            // Reported by the hook, once: its files stay in the folder above.
            ids.set(key, null)
          }
        }
        const id = ids.get(key)
        if (!id) break
        parent = id
      }
      into.push(parent)
    }
    return into
  }

  // Everything under the place on show, or the files picked, as one zip.
  const [zipping, setZipping] = useState<string | null>(null)
  const canZip = selectedDocs.length > 0 || !!place.client || !!place.shared
  async function downloadAsZip() {
    try {
      setZipping('Preparing')
      const picked = selectedDocs.length > 0
      let files: RegisterDocument[] = selectedDocs
      if (!picked) {
        files = []
        // Every file of the place, whatever the list is filtered to.
        for (;;) {
          const page = await listDocumentRegister(
            {
              search: '',
              ...NO_FILTERS,
              clientIds: place.client ? [place.client.id] : [],
              records: place.record ? [place.record.kind] : [],
              recordIds: place.record ? [place.record.id] : [],
              shared: !!place.shared,
            },
            files.length,
            200,
          )
          files.push(...page.documents)
          if (page.documents.length === 0 || files.length >= page.total || files.length > MAX_ZIP_FILES) break
        }
      }
      const folders = await listAllDocumentFolders()
      // A folder's zip takes in the folders inside it.
      if (!picked && place.folder) {
        const within = foldersUnder(folders, place.folder.id)
        files = files.filter((f) => !!f.folderId && within.has(f.folderId))
      }
      const refusal = zipRefusal(files)
      if (refusal) return notifyError(refusal)
      const paths = zipPaths(files, folders, {
        ownFilesLabel: tr('Client Documents'),
        flat: picked,
        // Leaves out the levels above the place, so the zip opens on what was asked for.
        strip: place.folder ? 3 + place.folder.trail.length : place.record ? 2 : place.client ? 1 : 0,
      })
      const { downloadZip } = await import('client-zip')
      async function* entries() {
        for (const [i, file] of files.entries()) {
          setZipping(`Zipping ${i + 1} of ${files.length}`)
          const response = await fetch((await getRegisterDocumentUrl(file.record, file.id)).url)
          if (!response.ok) throw new Error(`Could not download ${file.fileName}.`)
          yield { name: paths[i].path, input: response, lastModified: new Date(file.createdAtUtc) }
        }
      }
      const blob = await downloadZip(entries()).blob()
      const name = place.folder?.name ?? (place.record?.kind === 'engagement' ? place.record.name : place.client?.name) ?? 'Documents'
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${name.replace(/[\\/:*?"<>|]/g, '_')}.zip`
      a.click()
      // After the click has been taken up.
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to make the zip.')
    } finally {
      setZipping(null)
    }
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

  const anyDraft = Object.values(draft).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))
  function clearFilters() {
    setSearch('')
    setFilters(NO_FILTERS)
  }

  const shownBelow = anyApplied || search ? [] : below
  const filedOn = (doc: RegisterDocument) => (doc.record === 'client' ? tr('The client') : doc.recordName)
  const kept = (doc: RegisterDocument) =>
    doc.onHold ? 'On hold' : doc.retainUntil && doc.retainUntil > todayIso ? `Kept until ${formatDate(doc.retainUntil)}` : null

  // The first load is one wait: the tree, the list and its filters arrive together.
  if (query.isLoading || facets.isLoading || clients.isLoading || engagements.isLoading) return <PageLoading />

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
          {/* What can be done with the files picked. Some need exactly one. */}
          <RibbonGroup label="File">
            <RibbonButton icon={ExternalLink} label="Open" disabled={!selected} onClick={() => selected && void openFile(selected)} />
            <RibbonButton
              icon={Download}
              label="Download"
              disabled={selectedDocs.length === 0}
              // One after another, so the browser saves each.
              onClick={async () => {
                for (const doc of selectedDocs) await downloadFile(doc)
              }}
            />
            <RibbonButton
              icon={FolderArchive}
              label={zipping ?? (selectedDocs.length > 0 ? 'Download as Zip' : 'Download Folder')}
              disabled={!canZip || !!zipping}
              title={canZip ? undefined : tr('Pick files, or a client, an engagement or a folder, to download as one zip.')}
              onClick={() => void downloadAsZip()}
            />
            {mayEdit && (
              <RibbonButton
                icon={FolderInput}
                label="Move"
                disabled={selectedDocs.length === 0}
                onClick={() => setMoving(selectedDocs)}
              />
            )}
            <RibbonButton
              icon={Trash2}
              label="Delete"
              disabled={selectedDocs.length === 0 || !selectedDocs.every((d) => mayChange(d.record))}
              onClick={() => setRemoving(selectedDocs)}
            />
            {/* Everything about the one file picked that opens its drawer. */}
            <RibbonMenu
              icon={Info}
              label="Details"
              items={[
                { icon: Info, label: 'Properties', disabled: !selected, onSelect: () => selected && openAt(selected, 'details') },
                { icon: ShieldCheck, label: 'Approval', disabled: !selected, onSelect: () => selected && openAt(selected, 'approval') },
                {
                  icon: History,
                  label: 'Version History',
                  disabled: !selected || selected.versionCount < 2,
                  onSelect: () => selected && openAt(selected, 'versions'),
                },
                { icon: ScrollText, label: 'History', disabled: !selected, onSelect: () => selected && openAt(selected, 'history') },
                { icon: EyeOff, label: 'Access', disabled: !selected, onSelect: () => selected && openAt(selected, 'access') },
              ]}
            />
          </RibbonGroup>
          <RibbonGroup label="Workflow">
            <RibbonButton
              icon={Send}
              label="Send for Approval"
              disabled={submittable.length === 0 || submit.isPending}
              // Each on its own, so one refusal doesn't stop the rest; the hook reports it.
              onClick={() => void Promise.allSettled(submittable.map((d) => submit.mutateAsync({ record: d.record, documentId: d.id })))}
            />
            {mayEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild disabled={!selected || update.isPending}>
                  <RibbonButton icon={Tag} label="Change Status" menu disabled={!selected || update.isPending} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" sideOffset={RIBBON_MENU_OFFSET} className={cn(RIBBON_MENU, OVERLAY_SURFACE)}>
                  {DOCUMENT_STATUSES.filter((status) => status !== selected?.status).map((status) => (
                    <DropdownMenuItem key={status} className={RIBBON_MENU_ITEM} onSelect={() => selected && changeStatus(selected, status)}>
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
              <RibbonMenu
                icon={Folder}
                label="Folder"
                items={[
                  { icon: FolderPen, label: 'Rename Folder', disabled: !place.folder, onSelect: () => setNaming('rename') },
                  { icon: FolderX, label: 'Delete Folder', disabled: !place.folder, onSelect: () => setDeletingFolder(true) },
                  { icon: EyeOff, label: 'Folder Access', disabled: !place.folder, onSelect: () => setFolderAccess(true) },
                  {
                    icon: FolderTree,
                    // Adds the folders of its template that the client or engagement on show doesn't have.
                    label: 'Apply Template',
                    disabled: !place.record || applyTemplate.isPending,
                    onSelect: () => place.record && applyTemplate.mutate({ record: place.record.kind, recordId: place.record.id }),
                  },
                ]}
              />
            </RibbonGroup>
          )}
          {/* How the place on show is drawn. Each is named for what a click gives, so it reads as the way back as well. */}
          <RibbonGroup label="View">
            <RibbonButton
              icon={icons ? List : LayoutGrid}
              label={icons ? 'List View' : 'Icon View'}
              onClick={() => setView(icons ? 'list' : 'icons')}
            />
            <RibbonButton
              icon={hereOnly ? Files : File}
              label={hereOnly ? 'All Levels' : 'This Level Only'}
              disabled={!!place.shared}
              title={hereOnly ? 'List every file under the place on show.' : 'List only the files directly in the place on show.'}
              onClick={() => {
                setHereOnly(!hereOnly)
                setPickedKeys([])
              }}
            />
          </RibbonGroup>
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
          accept={uploadAccept(uploadRules.types)}
          onChange={(e) => {
            const files = acceptDocuments(e.target.files, uploadRules)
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
              setPickedKeys([])
            }}
            fallbackClients={facets.data?.clients ?? []}
            actions={treeActions}
            onDropFiles={mayEdit ? dropOn : undefined}
            sharedEntry
            counts={counts}
          />

          <div
            className={cn('flex min-w-0 flex-1 flex-col', desktopOver && 'outline-2 -outline-offset-2 outline-primary')}
            // Only for files from the desktop; a row dragged to the tree carries its own type.
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return
              e.preventDefault()
              e.dataTransfer.dropEffect = mayDropHere ? 'copy' : 'none'
              setDesktopOver(mayDropHere)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDesktopOver(false)
            }}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return
              // Always taken, or the browser opens the file in place of the app.
              e.preventDefault()
              setDesktopOver(false)
              if (mayDropHere) void dropFromDesktop(e.dataTransfer.items)
              else notifyError(tr('Pick a client or an engagement you can add files to, then drop them there.'))
            }}
          >

            {query.isLoading ? (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                <Spinner className="size-6" />
              </div>
            ) : query.isError && query.data === undefined ? (
              // A failed fetch is not an empty folder.
              <EmptyState fill icon={CloudOff} title="Could not load the documents." hint="Check your connection and try again." />
            ) : documents.length === 0 && shownBelow.length === 0 && !(anyApplied || search) ? (
              place.shared ? (
                <EmptyState fill icon={Share2} title="Nothing is shared with you." hint="Files and folders other people share with you appear here." />
              ) : placeKey(place) === placeKey({}) ? (
                <EmptyState fill icon={Files} title="No documents yet." hint={tr('Files added to engagements and clients appear here.')} />
              ) : place.record && mayChange(place.record.kind) ? (
                // Somewhere files can go, so the way to add one is right here.
                <EmptyState
                  fill
                  icon={FolderOpen}
                  title="Nothing is filed here yet."
                  hint="Upload a file to start, or make folders to keep things in order."
                  action={
                    <Button type="button" size="sm" className={PANEL_BUTTON_PRIMARY} onClick={() => fileInput.current?.click()}>
                      <Upload size={14} />
                      Upload File
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  fill
                  icon={FolderOpen}
                  title="Nothing is filed here yet."
                  hint={place.record ? undefined : tr('Pick one of its engagements, or its own documents, to add files.')}
                />
              )
            ) : (
              <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-auto">
                {icons ? (
                  <div
                    className={cn(
                      'grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] content-start gap-1 p-3 transition-opacity',
                      query.isPlaceholderData && !noFiles && 'opacity-50',
                    )}
                  >
                    {shownBelow.map((item) => (
                      <button
                        key={placeKey(item.place)}
                        type="button"
                        title={item.name}
                        onClick={() => {
                          setPlace(item.place)
                          setPickedKeys([])
                        }}
                        className={cn(TILE, 'text-muted-foreground hover:text-foreground')}
                      >
                        {item.restricted && <EyeOff size={12} strokeWidth={1.5} aria-label="Restricted" className="absolute top-1.5 right-1.5" />}
                        {/* The same icon the tree gives it. */}
                        {item.place.record?.kind === 'engagement' && !item.place.folder ? (
                          <BriefcaseBusiness size={28} strokeWidth={1.25} className="shrink-0" />
                        ) : (
                          <Folder size={28} strokeWidth={1.25} className="shrink-0" />
                        )}
                        <span className="line-clamp-2 w-full break-words">
                          {item.name} ({item.count})
                        </span>
                      </button>
                    ))}
                    {documents.map((doc) => {
                      const on = pickedKeys.includes(keyOf(doc))
                      const keptNote = kept(doc)
                      return (
                        <div
                          key={keyOf(doc)}
                          aria-selected={on}
                          title={doc.fileName}
                          draggable={mayEdit}
                          onDragStart={(e) => {
                            dragged.current = on ? selectedDocs : [doc]
                            e.dataTransfer.setData(FILE_DRAG_TYPE, String(dragged.current.length))
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                          onClick={(e) => pick(doc, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })}
                          onDoubleClick={() => openAt(doc, 'details')}
                          className={cn(TILE, on && 'border-border bg-row-hover', doc.recordArchived && 'text-muted-foreground')}
                        >
                          <span className="absolute top-1.5 right-1.5 flex gap-1 text-muted-foreground">
                            {doc.restricted && <EyeOff size={12} strokeWidth={1.5} aria-label="Restricted" />}
                            {keptNote && <Lock size={12} strokeWidth={1.5} aria-label={keptNote} />}
                          </span>
                          <FileTypeIcon format={fileFormat(doc.contentType)} className="size-7" />
                          <span className="line-clamp-2 w-full break-words">{doc.fileName}</span>
                          <span className="w-full truncate text-helper text-muted-foreground">{doc.documentType}</span>
                        </div>
                      )
                    })}
                    {documents.length === 0 && shownBelow.length === 0 && (
                      <p className="col-span-full py-8 text-label text-muted-foreground">No documents match your filters.</p>
                    )}
                  </div>
                ) : (
                <>
                {/* The lines between rows and columns sit back, so the list reads before its grid. */}
                <table className="w-full min-w-[1060px] table-fixed border-separate border-spacing-0 text-left [&_tbody_tr:last-child>td]:border-b [&_td]:border-border/50 [&_th]:border-l-border/50">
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
                            <ColumnTextFilter label="Name" value={search} placeholder="Search Documents" onChange={setSearch} />
                          </ColumnHeading>
                            </span>
                          </span>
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
                    <tbody className={cn('transition-opacity', query.isPlaceholderData && !noFiles && 'opacity-50')}>
                      {shownBelow.map((item) => (
                        <tr
                          key={placeKey(item.place)}
                          onClick={() => {
                            setPlace(item.place)
                            setPickedKeys([])
                          }}
                          // Lights up under the pointer the way a tree row does.
                          className={cn(TABLE_TR, 'h-row cursor-pointer text-muted-foreground hover:text-foreground')}
                        >
                          <td className={TABLE_TD} colSpan={place.record ? 7 : 8}>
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
                              {item.restricted && (
                                <span title="Restricted" className="shrink-0 text-muted-foreground">
                                  <EyeOff size={14} strokeWidth={1.5} aria-label="Restricted" />
                                </span>
                              )}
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
                        const on = pickedKeys.includes(keyOf(doc))
                        const keptNote = kept(doc)
                        return (
                          <tr
                            key={keyOf(doc)}
                            aria-selected={on}
                            draggable={mayEdit}
                            onDragStart={(e) => {
                              dragged.current = on ? selectedDocs : [doc]
                              e.dataTransfer.setData(FILE_DRAG_TYPE, String(dragged.current.length))
                              e.dataTransfer.effectAllowed = 'move'
                            }}
                            onClick={(e) => pick(doc, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey })}
                            onDoubleClick={() => openAt(doc, 'details')}
                            className={cn(TABLE_TR, 'h-row cursor-pointer', on && 'bg-row-hover', doc.recordArchived && 'text-muted-foreground')}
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
                                {doc.restricted && (
                                  <span title="Restricted" className="shrink-0 text-muted-foreground">
                                    <EyeOff size={14} strokeWidth={1.5} aria-label="Restricted" />
                                  </span>
                                )}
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
                </>
                )}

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
        history={shown ? <FileHistoryPanel record={shown.record} familyId={shown.familyId} /> : undefined}
        access={shown ? <AccessPanel target={{ record: shown.record, documentId: shown.id }} open={!!open} kind="file" /> : undefined}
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
              const { files, target, folderId, folders } = adding
              // Dropped folders are made first, by someone who may keep folders; otherwise every file goes where the drop was.
              const into =
                folders && levelOf('Documents', 'write') === 2 ? await makeFolders(target, folderId, folders) : files.map(() => folderId)
              // One at a time, so a big drop keeps inside the server's limit. Each failure is reported by the hook and the rest carry on.
              for (const [i, file] of files.entries()) {
                try {
                  if (target.kind === 'client') await uploadToClient.mutateAsync({ clientId: target.id, file, metadata: metadata[i], folderId: into[i] })
                  else await uploadToEngagement.mutateAsync({ engagementId: target.id, file, metadata: metadata[i], folderId: into[i] })
                } catch {
                  // Reported in place by the hook.
                }
              }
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

      <MoveDialog
        open={!!moving}
        onOpenChange={(next) => !next && setMoving(null)}
        files={movedAll}
        saving={folderActions.move.isPending}
        onMove={async (to) => {
          if (moving && (await moveFiles(moving, to))) setMoving(null)
        }}
      />

      <ConfirmDialog
        open={!!dropping}
        onOpenChange={(next) => !next && setDropping(null)}
        title={dropped && dropped.docs.length > 1 ? 'Move Documents' : 'Move Document'}
        message={
          (dropped && dropped.docs.length > 1
            ? `Move these ${dropped.docs.length} documents to ${dropped.to.folder?.name ?? dropped.to.record?.name ?? ''}? `
            : `Move "${dropped?.docs[0]?.fileName ?? ''}" to ${dropped?.to.folder?.name ?? dropped?.to.record?.name ?? ''}? `) +
          tr('Approval starts again on a different client or engagement.')
        }
        confirmLabel="Move"
        pending={folderActions.move.isPending}
        onConfirm={async () => {
          if (dropping) await moveFiles(dropping.docs, dropping.to)
          setDropping(null)
        }}
      />

      <FolderAccessDrawer open={folderAccess} onOpenChange={setFolderAccess} folder={place.folder ?? null} />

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
        title={removed.length > 1 ? 'Delete Documents' : 'Delete Document'}
        message={
          removed.length > 1
            ? `Delete these ${removed.length} documents? They move to the Recycle Bin, where they can be restored.`
            : `Delete "${removed[0]?.fileName ?? ''}"? It moves to the Recycle Bin, where it can be restored.`
        }
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={async () => {
          if (!removing) return
          // Each on its own, so one refusal doesn't stop the rest; the hook reports it.
          await Promise.allSettled(removing.map((doc) => remove.mutateAsync({ record: doc.record, id: doc.id })))
          setRemoving(null)
          setPickedKeys([])
        }}
      />
    </div>
  )
}
