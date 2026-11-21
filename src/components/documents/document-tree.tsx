import { useState } from 'react'
import { ChevronDown, ChevronRight, Ellipsis, Folder, FolderOpen, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/spinner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { OVERLAY_SURFACE } from '@/components/shared/dialog-form'
import { useClients } from '@/hooks/use-clients'
import { useDocumentFolders } from '@/hooks/use-documents'
import { useAllEngagements } from '@/hooks/use-engagements'
import { usePermissions } from '@/hooks/use-permissions'
import type { DocumentFolder, RegisterRecord } from '@/lib/api/documents'
import { tr } from '@/lib/terms'

/**
 * Where the Documents page is looking: everything, one client, one client's
 * own files or one engagement, and within those one folder.
 */
export interface Place {
  client?: { id: string; name: string }
  record?: { kind: RegisterRecord; id: string; name: string }
  /** The folder, with the folders it sits inside, outermost first. */
  folder?: { id: string; name: string; trail: { id: string; name: string }[] }
}

export const placeKey = (place: Place) => [place.client?.id, place.record?.kind, place.record?.id, place.folder?.id].join('|')

/** Each folder's full path ("Contracts / 2026"), for a picker. */
export function folderPaths(folders: DocumentFolder[]) {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const pathOf = (f: DocumentFolder): string => {
    const parent = f.parentId ? byId.get(f.parentId) : undefined
    return parent ? `${pathOf(parent)} / ${f.name}` : f.name
  }
  return folders.map((f) => ({ id: f.id, path: pathOf(f) })).sort((a, b) => a.path.localeCompare(b.path))
}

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
}: {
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
}) {
  const Chevron = open ? ChevronDown : ChevronRight
  const Icon = icon ?? (open || (onToggle === undefined && selected) ? FolderOpen : Folder)
  return (
    <div
      className={cn(
        'group flex h-8 shrink-0 items-center rounded-badge pr-2 text-label transition-colors',
        indent(depth),
        selected ? 'bg-surface-raised text-foreground' : 'text-muted-foreground hover:text-foreground',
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
          <DropdownMenuContent align="start" className={cn('w-52 p-2', OVERLAY_SURFACE)}>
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

type Shared = { place: Place; onPlace: (place: Place) => void; actions?: (at: Place) => TreeAction[] }

/** One folder and, once opened, the folders inside it. */
function FolderNode({
  folder,
  folders,
  trail,
  base,
  depth,
  place,
  onPlace,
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
        selected={placeKey(place) === placeKey(here)}
        open={children.length > 0 ? shownOpen : undefined}
        onToggle={children.length > 0 ? () => setOpen(!shownOpen) : undefined}
        onSelect={() => {
          setOpen(true)
          onPlace(here)
        }}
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
          />
        ))}
    </>
  )
}

/** A client's own files or an engagement, and under it that record's folders. */
function RecordNode({ label, base, depth, place, onPlace, actions }: { label: string; base: Place; depth: number } & Shared) {
  const [open, setOpen] = useState(false)
  // Opened by hand, or because the place on show is on this record.
  const shownOpen = open || (place.record?.kind === base.record!.kind && place.record.id === base.record!.id)
  // Asked for as soon as the row shows, so it only gets an arrow when it has folders.
  const folders = useDocumentFolders(base.record!.kind, base.record!.id)
  const all = folders.data ?? []
  const top = all.filter((f) => !f.parentId)
  return (
    <>
      <TreeRow
        depth={depth}
        label={label}
        selected={placeKey(place) === placeKey(base)}
        menu={actions?.(base)}
        open={top.length > 0 ? shownOpen : undefined}
        onToggle={top.length > 0 ? () => setOpen(!shownOpen) : undefined}
        onSelect={() => {
          setOpen(true)
          onPlace(base)
        }}
      />
      {shownOpen &&
        top.map((f) => <FolderNode key={f.id} folder={f} folders={all} trail={[]} base={base} depth={depth + 1} place={place} onPlace={onPlace} />)}
    </>
  )
}

/** A client: its own files, then its engagements. */
function ClientNode({
  client,
  engagements,
  place,
  onPlace,
  actions,
}: { client: { id: string; name: string }; engagements: { id: string; engagementName: string }[] } & Shared) {
  const [open, setOpen] = useState(false)
  const shownOpen = open || place.client?.id === client.id
  const here: Place = { client }
  return (
    <>
      <TreeRow
        depth={1}
        label={client.name}
        selected={placeKey(place) === placeKey(here)}
        menu={actions?.(here)}
        open={shownOpen}
        onToggle={() => setOpen(!shownOpen)}
        onSelect={() => {
          setOpen(true)
          onPlace(here)
        }}
      />
      {shownOpen && (
        <>
          <RecordNode
            label={tr('Client Documents')}
            base={{ client, record: { kind: 'client', id: client.id, name: client.name } }}
            depth={2}
            place={place}
            onPlace={onPlace}
            actions={actions}
          />
          {engagements.map((e) => (
            <RecordNode
              key={e.id}
              label={e.engagementName}
              base={{ client, record: { kind: 'engagement', id: e.id, name: e.engagementName } }}
              depth={2}
              place={place}
              onPlace={onPlace}
              actions={actions}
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
}: {
  /** The clients that have files, for someone who can't read the client list. */
  fallbackClients: { id: string; name: string }[]
} & Shared) {
  const { can } = usePermissions()
  const mayReadClients = can('Clients', 'read')
  const listed = useClients(mayReadClients)
  // Every engagement in one go, so opening a client has nothing to wait for.
  const engagements = useAllEngagements(can('Engagements', 'read'))
  const [open, setOpen] = useState(true)
  const clients = mayReadClients
    ? (listed.data ?? []).filter((c) => !c.isArchived).map((c) => ({ id: c.id, name: c.clientName }))
    : fallbackClients
  const sorted = [...clients].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <nav aria-label="Document folders" className="scrollbar-slim flex w-[300px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border p-2">
      <TreeRow
        depth={0}
        label={tr('All Clients')}
        selected={placeKey(place) === placeKey({})}
        menu={actions?.({})}
        open={open}
        onToggle={() => setOpen((v) => !v)}
        onSelect={() => {
          setOpen(true)
          onPlace({})
        }}
      />
      {open && mayReadClients && listed.isLoading && <Waiting depth={1} />}
      {open &&
        sorted.map((c) => (
          <ClientNode
            key={c.id}
            client={c}
            engagements={(engagements.data ?? []).filter((e) => e.clientId === c.id)}
            place={place}
            onPlace={onPlace}
            actions={actions}
          />
        ))}
    </nav>
  )
}
