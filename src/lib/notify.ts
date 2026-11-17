import { toast } from 'sonner'

/**
 * Errors show inside the surface they belong to. Every open drawer and sign-in
 * card registers here and shows the message as a banner; the most recently
 * opened wins, so a stacked drawer catches its own errors. With nothing open
 * the message falls back to a toast.
 *
 * Success messages stay toasts because the drawer has usually closed by then.
 */
/** A way out the message can offer, shown as a button in the banner. */
export interface AlertAction {
  label: string
  onClick: () => void
}

export interface SurfaceAlert {
  message: string
  action?: AlertAction
}

type Target = (alert: SurfaceAlert) => void

const targets: Target[] = []

/** Register a surface; returns the function that unregisters it. */
export function registerAlertTarget(target: Target): () => void {
  targets.push(target)
  return () => {
    const at = targets.lastIndexOf(target)
    if (at >= 0) targets.splice(at, 1)
  }
}

/** Show an error where the person is working. */
export function notifyError(message: string, options?: { action?: AlertAction }): void {
  const target = targets[targets.length - 1]
  if (target) target({ message, action: options?.action })
  else toast.error(message, options?.action ? { action: options.action, duration: 15000 } : undefined)
}
