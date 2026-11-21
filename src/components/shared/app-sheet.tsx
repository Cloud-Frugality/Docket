import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { ignoreNestedPopoverInteraction } from '@/components/shared/dialog-form'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { ALERT_TITLE, AlertBanner, useSurfaceAlert } from '@/components/shared/alert-banner'
import { cn } from '@/lib/utils'

// The app's right-hand drawer, detached from the viewport edge, with one
// header shape and an optional footer.
//
// Widths are a fixed list because Tailwind only compiles classes it can see.
// Each needs the ! because the primitive's sm:max-w-sm comes later in the
// stylesheet and would otherwise clamp a right-hand sheet to 384px.
const SHEET_WIDTH = {
  340: 'data-[side=right]:w-[340px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  368: 'data-[side=right]:w-[368px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  420: 'data-[side=right]:w-[420px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  448: 'data-[side=right]:w-[448px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  520: 'data-[side=right]:w-[520px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  608: 'data-[side=right]:w-[608px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  668: 'data-[side=right]:w-[668px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  737: 'data-[side=right]:w-[737px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  820: 'data-[side=right]:w-[820px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  // Fits the rate card grid's 838px of fixed columns without a horizontal scroll.
  900: 'data-[side=right]:w-[900px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  1040: 'data-[side=right]:w-[1040px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  1120: 'data-[side=right]:w-[1120px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
  1320: 'data-[side=right]:w-[1320px]! data-[side=right]:max-w-[96vw]! data-[side=right]:sm:max-w-[96vw]!',
} as const

type AppSheetWidth = keyof typeof SHEET_WIDTH

// Filter drawers end in Clear Filter and Apply, because they change what's
// behind them. A browse drawer that only closes ends in Done.
export function AppSheet({
  trigger,
  open,
  onOpenChange,
  title,
  subtitle,
  actions,
  width = 340,
  footer,
  loading = false,
  children,
  contentClassName,
  unsavedValue,
}: {
  /** Optional opener. Leave it out to drive the sheet with `open`. */
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  title: string
  /** One truncating line under the title. */
  subtitle?: ReactNode
  /** Header buttons, left of the close X. */
  actions?: ReactNode
  width?: AppSheetWidth
  /** Rendered as is after the body. */
  footer?: ReactNode
  /** Shows a centred spinner in the body and hides the footer, so Save can't be pressed early. */
  loading?: boolean
  children: ReactNode
  contentClassName?: string
  /**
   * The form's state. When set, closing with changes asks "Discard Changes?"
   * first. The baseline is taken on the first click or keypress, after the
   * form has loaded, so loading never counts as an edit. The form's own Cancel
   * and Save close through the caller, so they skip the prompt.
   */
  unsavedValue?: unknown
}) {
  const [selfOpen, setSelfOpen] = useState(false)
  const isOpen = open ?? selfOpen
  const setOpen = onOpenChange ?? setSelfOpen
  // Errors raised while the drawer is open show inside it rather than as a
  // toast. They clear when the person edits or the drawer closes.
  const [alert, setAlert] = useSurfaceAlert(isOpen)

  // Compared only when a close is asked for, not on every render, so a big form pays nothing.
  const valueRef = useRef(unsavedValue)
  valueRef.current = unsavedValue
  const baseline = useRef<string | null>(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const tracking = unsavedValue !== undefined
  // Once closed or not editing, the next edit starts a fresh snapshot.
  useEffect(() => {
    if (!isOpen || !tracking) baseline.current = null
  }, [isOpen, tracking])
  function snapshotOnFirstTouch(e: SyntheticEvent) {
    if (tracking && baseline.current === null && e.nativeEvent.isTrusted) {
      baseline.current = JSON.stringify(valueRef.current)
    }
  }
  function requestOpenChange(next: boolean) {
    if (!next && baseline.current !== null && JSON.stringify(valueRef.current) !== baseline.current) {
      setConfirmingDiscard(true)
      return
    }
    setOpen(next)
  }

  // Callers often derive the subtitle from the same state as `open`, so it
  // empties as closing starts and the header would jump mid animation. Hold
  // the last real one instead.
  const [heldSubtitle, setHeldSubtitle] = useState(subtitle)
  useEffect(() => {
    if (subtitle) setHeldSubtitle(subtitle)
  }, [subtitle])

  return (
    <Sheet open={isOpen} onOpenChange={requestOpenChange}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent
        side="right"
        showCloseButton={false}
        className={cn(
          'flex flex-col gap-0 p-0 text-foreground outline-none',
          SHEET_WIDTH[width],
          'data-[side=right]:inset-y-3 data-[side=right]:right-3 data-[side=right]:h-auto rounded-card border border-border',
          // A drawer that changes width between steps slides rather than snaps.
          // Open and close are keyframe animations, so this doesn't touch them.
          'motion-safe:transition-[width]',
          contentClassName,
        )}
        // Nested selects and date pickers portal outside the sheet, so their
        // clicks would otherwise close it.
        onInteractOutside={ignoreNestedPopoverInteraction}
        // Otherwise Radix focuses and highlights the first control on open.
        onOpenAutoFocus={(e) => e.preventDefault()}
        // React events bubble through portals, so a pick in a nested select
        // counts as touching the form too.
        onPointerDownCapture={tracking ? snapshotOnFirstTouch : undefined}
        onChangeCapture={alert ? () => setAlert(null) : undefined}
        onKeyDownCapture={tracking ? snapshotOnFirstTouch : undefined}
      >
        <SheetHeader className="flex-row items-center justify-between gap-2 border-b border-border px-5 py-4.5">
          <div className="min-w-0">
            <SheetTitle className="font-small! text-label font-normal tracking-wide text-foreground">{title}</SheetTitle>
            {heldSubtitle && <p className="truncate text-helper text-muted-foreground">{heldSubtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <SheetClose asChild>
              <button type="button" aria-label="Close" className="-mr-1 shrink-0 rounded-badge p-1 text-muted-foreground hover:text-foreground">
                <X size={16} strokeWidth={1.5} />
              </button>
            </SheetClose>
          </div>
        </SheetHeader>
        {alert && (
          <div className="shrink-0 px-5 pt-4">
            <AlertBanner title={ALERT_TITLE} action={alert.action} onDismiss={() => setAlert(null)}>
              {alert.message}
            </AlertBanner>
          </div>
        )}
        {/* min-h-0 so the spinner doesn't stretch the sheet past its inset. */}
        {loading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Spinner className="size-6" />
          </div>
        ) : (
          children
        )}
        {loading ? null : footer}
      </SheetContent>
      {tracking && (
        <ConfirmDialog
          open={confirmingDiscard}
          onOpenChange={setConfirmingDiscard}
          title="Discard Changes?"
          message={`Your changes to ${title} have not been saved. Closing now will lose them.`}
          confirmLabel="Discard"
          onConfirm={() => {
            setConfirmingDiscard(false)
            setOpen(false)
          }}
        />
      )}
    </Sheet>
  )
}

// The button for `actions`. Icon-only by default so several don't crowd the
// title. It has both aria-label and title, for screen readers and hover.
export function SheetHeaderAction({
  icon: Icon,
  label,
  text,
  onClick,
  danger,
  disabled,
}: {
  icon: LucideIcon
  label: string
  /** Spells the verb out, for a header with a single action that's easy to miss as an icon. */
  text?: string
  onClick: () => void
  danger?: boolean
  /** Greyed rather than hidden, so buttons don't jump around as you browse. */
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-badge text-muted-foreground transition-colors',
        text ? 'gap-1.5 px-2' : 'w-7',
        danger ? 'hover:text-error' : 'hover:text-foreground',
        'disabled:cursor-default disabled:opacity-50 disabled:hover:text-muted-foreground',
      )}
    >
      <Icon size={16} strokeWidth={1.5} />
      {text && <span className="text-helper">{text}</span>}
    </button>
  )
}
