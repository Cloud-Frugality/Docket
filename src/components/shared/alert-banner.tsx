import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { registerAlertTarget, type AlertAction, type SurfaceAlert } from '@/lib/notify'

/**
 * The in-place error banner. Drawers and sign-in cards show their errors this
 * way rather than as a toast in the corner.
 */
export function AlertBanner({
  title,
  children,
  action,
  onDismiss,
}: {
  title: string
  children: ReactNode
  /** A way out, shown as a button under the message. */
  action?: AlertAction
  /** Shows a close button when given. */
  onDismiss?: () => void
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-badge border-l-2 border-warning-accent bg-warning-surface px-3 py-2.5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-label font-normal text-warning-title">{title}</p>
        <p className="text-helper text-warning-body">{children}</p>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="mt-1 self-start cursor-pointer text-helper text-warning-title underline underline-offset-2"
          >
            {action.label}
          </button>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-mr-1 shrink-0 cursor-pointer rounded-badge p-0.5 text-warning-body hover:text-warning-title"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      )}
    </div>
  )
}

/**
 * Holds a surface's error while it's open (see src/lib/notify.ts). The surface
 * renders it with AlertBanner and clears it as the person edits.
 */
export function useSurfaceAlert(open: boolean) {
  const [message, setMessage] = useState<SurfaceAlert | null>(null)
  useEffect(() => {
    if (!open) {
      setMessage(null)
      return
    }
    return registerAlertTarget(setMessage)
  }, [open])
  return [message, setMessage] as const
}

/** One title for every routed error, broad enough for any of them. */
export const ALERT_TITLE = 'Something needs attention'
