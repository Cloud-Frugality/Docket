import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  DIALOG_CONTENT,
  DIALOG_DESCRIPTION,
  DIALOG_TITLE,
} from '@/components/shared/dialog-form'

// The confirm dialog, in the same chrome as the create and edit forms. Callers
// own the open state, so onConfirm can keep it open after a failure.
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  confirmLabel,
  onConfirm,
  pending,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  message: ReactNode
  confirmLabel: string
  onConfirm: () => void
  /** Disables the action and swaps its label for a spinner while it runs. */
  pending?: boolean
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {/* Sized so the gaps around and between the two buttons all match. */}
      <AlertDialogContent className={cn(DIALOG_CONTENT, 'sm:max-w-[454px]')}>
        <div className="flex flex-col gap-2 p-6">
          <AlertDialogTitle className={DIALOG_TITLE}>{title}</AlertDialogTitle>
          <AlertDialogDescription className={DIALOG_DESCRIPTION}>{message}</AlertDialogDescription>
        </div>
        {/* mx-0 mb-0 undo the primitive's negative margins, which pushed the
            footer past the card edges. */}
        <AlertDialogFooter className="mx-0 mb-0 gap-5 rounded-b-none border-t border-border bg-footer p-5 sm:justify-center">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" className={BUTTON_SAVE} disabled={pending} onClick={onConfirm}>
            {pending ? <Spinner /> : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
