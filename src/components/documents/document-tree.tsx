import { useState, type DragEvent } from 'react'
import {
  BriefcaseBusiness,
  Building2,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  EyeOff,
  Folder,
  FolderOpen,
  Search,
  Share2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FIELD_INPUT, NO_AUTOFILL, OVERLAY_SURFACE } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
// The same surface as the ribbon's menus, so the two can't drift apart.
import { RIBBON_MENU } from '@/components/shared/ribbon'
import { useClients } from '@/hooks/use-clients'
import { useAllDocumentFolders, useDocumentFolders } from '@/hooks/use-documents'
import { useAllEngagements } from '@/hooks/use-engagements'
import { usePermissions } from '@/hooks/use-permissions'
import type { DocumentFolder, FileCounts, MoveTarget, RegisterRecord } from '@/lib/api/documents'
import { searchTree } from '@/lib/document-tree-search'
import { tr } from '@/lib/terms'

/**
 * Where the Documents page is looking: everything, one client, one client's
 * own files or one engagement, and within those one folder. Or, apart from
 * all of that, what has been shared with the person.
 */
export interface Place {
  client?: { id: string; name: string }
  record?: { kind: RegisterRecord; id: string; name: string }
  /** The folder, with the folders it sits inside, outermost first. */
  folder?: { id: string; name: string; trail: { id: string; name: string }[] }
  /** Shared with Me: files from anywhere, so no client, record or folder. */
  shared?: true
}

export const placeKey = (place: Place) =>
  [place.shared ? 'shared' : '', place.client?.id, place.record?.kind, place.record?.id, place.folder?.id].join('|')

/** What a dragged row carries, so a tree row knows files are over it. */
export const FILE_DRAG_TYPE = 'application/x-stencil-files'

// One step in per level, to a limit. Classes rather than a computed style, so Tailwind sees them.
const INDENT = ['pl-1', 'pl-5', 'pl-9', 'pl-13', 'pl-17', 'pl-21', 'pl-25']
const indent = (depth: number) => INDENT[Math.min(depth, INDENT.length - 1)]

export function TreeRow({
  depth,
  label,
  icon,
  selected,
  open,
  onToggle,
  onSelect,
  menu,
  restricted,
  onDropFiles,
  count,
}: {
  /** Files dragged from the list can be dropped on this row. */
  onDropFiles?: () => void
  /** How many files are here, shown at the end of the row. */
  count?: number
  depth: number
  label: string
  /** Instead of the folder, on a tree that isn't of folders. */
  icon?: LucideIcon
  selected: boolean
  /** Undefined on a row with nothing under it. */
  open?: boolean
  onToggle?: () => void
  onSelect: () => void
  /** What this row offers under its three dots. */
  menu?: TreeAction[]
  /** Only the people and teams named for it see it. */
  restricted?: boolean
}) {
  const Chevron = open ? ChevronDown : ChevronRight
  const Icon = icon ?? (open || (onToggle === undefined && selected) ? FolderOpen : Folder)
  // Lit while files are held over it, so it is plain where they will land.
  const [over, setOver] = useState(false)
  const carriesFiles = (e: DragEvent) => !!onDropFiles && e.dataTransfer.types.includes(FILE_DRAG_TYPE)
  return (
    <div
      onDragOver={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        setOver(false)
        onDropFiles?.()
      }}
      className={cn(
        'group flex h-8 shrink-0 items-center rounded-badge pr-2 text-label transition-colors',
        indent(depth),
        selected || over ? 'bg-surface-raised text-foreground' : 'text-muted-foreground hover:text-foreground',
        over && 'outline outline-1 outline-primary',
      )}
    >
      {onToggle ? (
        <button
          type="button"
          aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
          aria-expanded={open}
          onClick={onToggle}
          className="flex size-6 shrink-0 cursor-pointer items-center justify-center"
        >
          <Chevron size={14} strokeWidth={1.5} />
        </button>
      ) : (
        <span aria-hidden className="size-6 shrink-0" />
      )}
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        title={label}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
      >
        <Icon size={16} strokeWidth={1.5} className="shrink-0" />
        <span className="truncate">{label}</span>
        {count !== undefined && (
          <span aria-label={`${count} ${count === 1 ? 'document' : 'documents'}`} className="shrink-0">
            ({count})
          </span>
        )}
        {restricted && <EyeOff size={12} strokeWidth={1.5} aria-label="Restricted" className="shrink-0" />}
      </button>
      {menu && menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* Shown on hover, and kept while its menu is open or it has the keyboard. */}
            <button
              type="button"
              aria-label={`More for ${label}`}
              className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-badge opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
            >
              <Ellipsis size={16} strokeWidth={1.5} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className={cn(RIBBON_MENU, OVERLAY_SURFACE)}>
            {menu.map((item) => (
              <DropdownMenuItem key={item.label} className="cursor-pointer gap-3 px-3 py-2 text-label" onSelect={item.onSelect}>
                <item.icon size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

function Waiting({ depth }: { depth: number }) {
  return (
    <div className={cn('flex h-8 items-center', indent(depth))}>
      <span className="flex size-6 items-center justify-center">
        <Spinner />
      </span>
    </div>
  )
}

/** One entry of a row's menu. */
export type TreeAction = { icon: LucideIcon; label: string; onSelect: () => void }

type Shared = {
  place: Place
  onPlace: (place: Place) => void
  actions?: (at: Place) => TreeAction[]
  /** Files dragged from the list were dropped on a client's files, an engagement or a folder. */
  onDropFiles?: (at: Place) => void
  /** Given, every client, record and folder shows how many files it holds. */
  counts?: FileCounts
}

/** One folder and, once opened, the folders inside it. */
function FolderNode({
  folder,
  folders,
  trail,
  base,
  depth,
  place,
  onPlace,
  onDropFiles,
  counts,
}: {
  folder: DocumentFolder
  /** Every folder of the record. */
  folders: DocumentFolder[]
  trail: { id: string; name: string }[]
  /** The client and record the folder is on. */
  base: Place
  depth: number
} & Shared) {
  const [open, setOpen] = useState(false)
  const children = folders.filter((f) => f.parentId === folder.id)
  const here: Place = { ...base, folder: { id: folder.id, name: folder.name, trail } }
  // Opened by hand, or because the folder on show is somewhere inside it.
  const holdsPlace = !!place.folder?.trail.some((t) => t.id === folder.id)
  const shownOpen = open || holdsPlace
  return (
    <>
      <TreeRow
        depth={depth}
        label={folder.name}
        restricted={folder.restricted}
        selected={placeKey(place) === placeKey(here)}
        open={children.length > 0 ? shownOpen : undefined}
        onToggle={children.length > 0 ? () => setOpen(!shownOpen) : undefined}
        onSelect={() => {
          setOpen(true)
          onPlace(here)
        }}
        onDropFiles={onDropFiles && (() => onDropFiles(here))}
        count={counts && (counts.folders ? (counts.folders[folder.id] ?? 0) : folder.files)}
      />
      {shownOpen &&
        children.map((child) => (
          <FolderNode
            key={child.id}
            folder={child}
            folders={folders}
            trail={[...trail, { id: folder.id, name: folder.name }]}
            base={base}
            depth={depth + 1}
            place={place}
            onPlace={onPlace}
            onDropFiles={onDropFiles}
            counts={counts}
          />
        ))}
    </>
  )
}

// With folder counts given, only the folders that hold something and the ones above them.
export function holding<F extends { id: string; parentId: string | null }>(folders: F[], counts?: Record<string, number>) {
  if (!counts) return folders
  const keep = new Set<string>()
  for (const folder of folders) {
    if (!counts[folder.id]) continue
    for (let at: F | undefined = folder; at && !keep.has(at.id); at = folders.find((f) => f.id === at?.parentId)) keep.add(at.id)
  }
  return folders.filter((f) => keep.has(f.id))
}

/** A client's own files or an engagement, and under it that record's folders. */
function RecordNode({ label, base, depth, place, onPlace, actions, onDropFiles, counts }: { label: string; base: Place; depth: number } & Shared) {
  const [open, setOpen] = useState(false)
  // Opened by hand, or because the place on show is on this record.
  const shownOpen = open || (place.record?.kind === base.record!.kind && place.record.id === base.record!.id)
  // Asked for as soon as the row shows, so it only gets an arrow when it has folders.
  const folders = useDocumentFolders(base.record!.kind, base.record!.id)
  const all = holding(folders.data ?? [], counts?.folders)
  const top = all.filter((f) => !f.parentId)
  return (
    <>
      <TreeRow
        depth={depth}
        label={label}
        // An engagement is not a folder, so it doesn't look like one.
        icon={base.record!.kind === 'engagement' ? BriefcaseBusiness : undefined}
        selected={placeKey(place) === placeKey(base)}
        menu={actions?.(base)}
        open={top.length > 0 ? shownOpen : undefined}
        onToggle={top.length > 0 ? () => setOpen(!shownOpen) : undefined}
        onSelect={() => {
          setOpen(true)
          onPlace(base)
        }}
        onDropFiles={onDropFiles && (() => onDropFiles(base))}
        // A record lists every file on it, so that is what it counts.
        count={counts && (counts.records[`${base.record!.kind}:${base.record!.id}`] ?? 0)}
      />
      {shownOpen &&
        top.map((f) => (
          <FolderNode
            key={f.id}
            folder={f}
            folders={all}
            trail={[]}
            base={base}
            depth={depth + 1}
            place={place}
            onPlace={onPlace}
            onDropFiles={onDropFiles}
            counts={counts}
          />
        ))}
    </>
  )
}

/** A client: its own files, then its engagements. */
function ClientNode({
  client,
  engagements,
  ownFiles,
  depth,
  place,
  onPlace,
  actions,
  onDropFiles,
  counts,
}: {
  client: { id: string; name: string }
  depth: number
  engagements: { id: string; engagementName: string }[]
  /** Whether the client's own files are offered. */
  ownFiles: boolean
} & Shared) {
  const [open, setOpen] = useState(false)
  const shownOpen = open || place.client?.id === client.id
  const here: Place = { client }
  return (
    <>
      <TreeRow
        depth={depth}
        label={client.name}
        selected={placeKey(place) === placeKey(here)}
        menu={actions?.(here)}
        // Its own files and every engagement's, as its list shows them.
        count={counts && (counts.clients[client.id] ?? 0)}
        open={shownOpen}
        onToggle={() => setOpen(!shownOpen)}
        onSelect={() => {
          setOpen(true)
          onPlace(here)
        }}
      />
      {shownOpen && (
        <>
          {ownFiles && (
            <RecordNode
              label={tr('Client Documents')}
              base={{ client, record: { kind: 'client', id: client.id, name: client.name } }}
              depth={depth + 1}
              place={place}
              onPlace={onPlace}
              actions={actions}
              onDropFiles={onDropFiles}
              counts={counts}
            />
          )}
          {engagements.map((e) => (
            <RecordNode
              key={e.id}
              label={e.engagementName}
              base={{ client, record: { kind: 'engagement', id: e.id, name: e.engagementName } }}
              depth={depth + 1}
              place={place}
              onPlace={onPlace}
              actions={actions}
              onDropFiles={onDropFiles}
              counts={counts}
            />
          ))}
        </>
      )}
    </>
  )
}

/**
 * The Documents page's folders: every client, its own files and its
 * engagements, and the folders people have made on each.
 */
export function DocumentTree({
  place,
  onPlace,
  actions,
  fallbackClients,
  targets,
  className,
  onDropFiles,
  sharedEntry,
  counts,
  allRow,
}: {
  /** Offers Shared with Me above the clients, on a page whose list can show it. */
  sharedEntry?: boolean
  /** The clients that have files, for someone who can't read the client list. */
  fallbackClients: { id: string; name: string }[]
  /** Shows only these places instead: where a file may be moved to. */
  targets?: MoveTarget[]
  /** Keeps the All Clients row above `targets`, on a page that browses them. */
  allRow?: boolean
  /** Its size and edges, when it isn't the page's left pane. */
  className?: string
} & Shared) {
  const { can } = usePermissions()
  const mayReadClients = can('Clients', 'read')
  const listed = useClients(mayReadClients && !targets)
  // Every engagement in one go, so opening a client has nothing to wait for.
  const engagements = useAllEngagements(can('Engagements', 'read') && !targets)
  const [open, setOpen] = useState(true)
  const clients =
    targets ??
    (mayReadClients ? (listed.data ?? []).filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.clientName })) : fallbackClients)
  const sorted = [...clients].sort((a, b) => a.name.localeCompare(b.name))
  const target = (id: string) => targets?.find((t) => t.id === id)
  // A picker starts at the clients, with nothing above them.
  const picker = !!targets && !allRow

  // Typing in the search box swaps the tree for what was found. Folders are
  // only fetched once someone searches.
  const [search, setSearch] = useState('')
  const searching = search.trim().length > 0
  const allFolders = useAllDocumentFolders(searching && !picker)
  // Given places search only those, and only the folders that hold something.
  const searched = targets
    ? targets.flatMap((t) => t.engagements.map((e) => ({ id: e.id, engagementName: e.name, clientId: t.id })))
    : (engagements.data ?? [])
  const matches = searching
    ? searchTree(search, sorted, searched, holding(allFolders.data ?? [], counts?.folders), tr('Client Documents'))
    : []

  return (
    <nav aria-label="Document folders" className={cn('flex flex-col', className ?? 'w-[300px] shrink-0 border-r border-border')}>
      {!picker && (
        <div className="shrink-0 px-2 pt-2">
          <div className="relative">
          <Search size={14} strokeWidth={1.5} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            placeholder="Search Folders"
            aria-label="Search Folders"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={100}
            className={cn(FIELD_INPUT, 'h-row px-9')}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear Search"
              onClick={() => setSearch('')}
              className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-badge text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          )}
          </div>
        </div>
      )}

      {searching && (
        <div className="scrollbar-slim flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {matches.map((match) => {
            const Icon = match.kind === 'client' ? Building2 : match.kind === 'engagement' ? BriefcaseBusiness : Folder
            return (
              <button
                key={placeKey(match.place)}
                type="button"
                title={match.where ? `${match.where} / ${match.name}` : match.name}
                // Going there closes the search, so the tree opens on the place picked.
                onClick={() => {
                  onPlace(match.place)
                  setSearch('')
                }}
                className="flex shrink-0 cursor-pointer items-center gap-2 rounded-badge px-2 py-1.5 text-left text-label text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
              >
                <Icon size={16} strokeWidth={1.5} className="shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-foreground">{match.name}</span>
                  {match.where && <span className="truncate text-helper">{match.where}</span>}
                </span>
              </button>
            )
          })}
          {matches.length === 0 &&
            (allFolders.isLoading ? <Waiting depth={0} /> : <EmptyState title="Nothing matches." hint="Try part of a name." />)}
        </div>
      )}

      {/* Hidden rather than taken away while searching, so the branches opened by hand stay open. */}
      <div className={cn('scrollbar-slim flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2', searching && 'hidden')}>
        {/* Neither of these is somewhere to put a file. */}
        {!picker && (
          <>
            {sharedEntry && (
              <TreeRow
                depth={0}
                label="Shared with Me"
                icon={Share2}
                selected={!!place.shared}
                onSelect={() => onPlace({ shared: true })}
              />
            )}
            <TreeRow
              depth={0}
              label={tr('All Clients')}
              selected={placeKey(place) === placeKey({})}
              menu={actions?.({})}
              count={counts && Object.values(counts.clients).reduce((sum, n) => sum + n, 0)}
              open={open}
              onToggle={() => setOpen((v) => !v)}
              onSelect={() => {
                setOpen(true)
                onPlace({})
              }}
            />
          </>
        )}
        {open && !targets && mayReadClients && listed.isLoading && <Waiting depth={1} />}
        {(open || picker) &&
          sorted.map((c) => (
            <ClientNode
              key={c.id}
              client={c}
              depth={picker ? 0 : 1}
              engagements={
                targets
                  ? (target(c.id)?.engagements ?? []).map((e) => ({ id: e.id, engagementName: e.name }))
                  : (engagements.data ?? []).filter((e) => e.clientId === c.id)
              }
              ownFiles={target(c.id)?.canFile ?? true}
              place={place}
              onPlace={onPlace}
              actions={actions}
              onDropFiles={onDropFiles}
              counts={counts}
            />
          ))}
      </div>
    </nav>
  )
}
