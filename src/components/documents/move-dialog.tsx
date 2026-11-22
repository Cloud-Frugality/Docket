import { useState } from 'react'
import { CornerDownRight, FolderInput, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { ALERT_TITLE, AlertBanner, useSurfaceAlert } from '@/components/shared/alert-banner'
import { BUTTON_CANCEL, BUTTON_SAVE, DIALOG_CONTENT, DIALOG_DESCRIPTION, DIALOG_TITLE, useResetOnOpen } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
import { DocumentTree, type Place } from '@/components/documents/document-tree'
import { useMoveTargets } from '@/hooks/use-documents'
import type { RegisterDocument } from '@/lib/api/documents'
import { cn } from '@/lib/utils'
import { tr } from '@/lib/terms'

const isAt = (file: RegisterDocument, to: Place) =>
  file.record === to.record?.kind && file.recordId === to.record.id && (file.folderId ?? null) === (to.folder?.id ?? null)

/**
 * Picks where files move to, from a tree of the clients, engagements and
 * folders the person may add to. A popup rather than a drawer, the one
 * exception, so the tree has room.
 */
export function MoveDialog({
  open,
  onOpenChange,
  files,
  saving,
  onMove,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  files: RegisterDocument[]
  saving: boolean
  onMove: (to: Place) => Promise<void>
}) {
  const targets = useMoveTargets(open)
  // An error from the move shows here rather than as a toast.
  const [alert, setAlert] = useSurfaceAlert(open)
  const [to, setTo] = useState<Place>({})
  const first = files[0]
  // The tree opens where the files are, when they are all on one client or engagement.
  useResetOnOpen(open, () =>
    setTo(
      first && files.every((f) => f.record === first.record && f.recordId === first.recordId)
        ? { client: { id: first.clientId, name: first.clientName }, record: { kind: first.record, id: first.recordId, name: first.recordName } }
        : {},
    ),
  )
  // Somewhere to put a file is a client's own files, an engagement or a folder, and not where they all are already.
  const canMove = !!to.record && !files.every((f) => isAt(f, to))
  const leaving = !!to.record && files.some((f) => f.record !== to.record?.kind || f.recordId !== to.record.id)
  // The place picked, spelled out, so it is plain where the file will land.
  const path = to.record
    ? [
        to.client?.name,
        to.record.kind === 'client' ? tr('Client Documents') : to.record.name,
        ...(to.folder ? [...to.folder.trail.map((t) => t.name), to.folder.name] : []),
      ]
        .filter(Boolean)
        .join(' / ')
    : ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={cn(DIALOG_CONTENT, 'sm:max-w-[520px]')}>
        <div className="flex items-center gap-3 p-6 pb-4">
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-pill border border-border bg-surface-raised text-primary">
            <FolderInput size={16} strokeWidth={1.5} />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <DialogTitle className={DIALOG_TITLE}>Move</DialogTitle>
            <DialogDescription className={cn(DIALOG_DESCRIPTION, 'truncate')}>
              {files.length > 1 ? `${files.length} files` : (first?.fileName ?? '')}
            </DialogDescription>
          </div>
        </div>
        {alert && (
          <div className="px-6 pb-4">
            <AlertBanner title={ALERT_TITLE} action={alert.action} onDismiss={() => setAlert(null)}>
              {alert.message}
            </AlertBanner>
          </div>
        )}
        {/* Set into the card, so it reads as the thing to pick from. */}
        <div className="mx-6 flex h-[340px] flex-col overflow-hidden rounded-card border border-border bg-background">
          {targets.isLoading ? (
            <div className="flex flex-1 items-center justify-center">
              <Spinner className="size-6" />
            </div>
          ) : !targets.data ? (
            <EmptyState title="Could not load where files can go." hint="Check your connection and try again." />
          ) : targets.data.length === 0 ? (
            <EmptyState title="Nowhere to move to." hint={tr('You cannot add files to any client or engagement.')} />
          ) : (
            <DocumentTree
              place={to}
              onPlace={(next) => {
                setTo(next)
                setAlert(null)
              }}
              targets={targets.data}
              fallbackClients={[]}
              className="min-h-0 flex-1"
            />
          )}
        </div>
        <div className="flex flex-col gap-2 px-6 pt-3 pb-5">
          <div className="flex items-center gap-2 rounded-card border border-border bg-surface-raised px-3 py-2.5 text-label">
            <CornerDownRight size={14} strokeWidth={1.5} className={cn('shrink-0', path ? 'text-primary' : 'text-muted-foreground')} />
            {path ? (
              <span className="truncate text-foreground" title={path}>
                {path}
              </span>
            ) : (
              <span className="text-muted-foreground">{tr("Pick a client's documents, an engagement or a folder.")}</span>
            )}
            {!!to.record && !canMove && <span className="shrink-0 text-muted-foreground">(where it is now)</span>}
          </div>
          {leaving ? (
            <p className="flex items-center gap-2 text-helper text-warning">
              <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0" />
              {tr('Approval starts again on a different client or engagement.')}
            </p>
          ) : (
            <p className="text-helper text-muted-foreground">A file moves with all of its versions.</p>
          )}
        </div>
        <div className="flex justify-center gap-5 border-t border-border bg-footer p-5">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" className={BUTTON_SAVE} disabled={!canMove || saving} onClick={() => void onMove(to)}>
            {saving ? <Spinner /> : 'Move'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
