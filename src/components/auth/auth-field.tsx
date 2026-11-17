import { type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// Shared warning treatment for the auth screens. A flagged field turns a
// subtle orange, a hint rather than an alarm, and keeps its own icon so you
// can still tell which field it is.

// The invalid chrome. Named so the intensity is adjusted once, and so the OTP
// code field (which has no icon box) can reuse the border.
export const AUTH_INVALID_BORDER = 'border-warning/45'
// Exported for the password fields' reveal (eye) button, which sits inside
// the field and has to turn with it.
export const AUTH_INVALID_ICON = 'text-warning/85'
// Applied to the Input while flagged: the placeholder and the typed text turn
// orange with the rest of the field. The ! beats the primitive's own
// placeholder colour.
export const AUTH_INVALID_PLACEHOLDER = 'text-warning/85 placeholder:text-warning/70!'

const ICON_STROKE = 1.5

/**
 * What is wrong with a flagged auth field, in words. The field points at this
 * with aria-describedby so screen readers hear it. Renders nothing without a
 * message.
 */
export function AuthFieldError({ id, message }: { id: string; message?: string | null }) {
  if (!message) return null
  return (
    <p id={id} className="text-helper text-warning">
      {message}
    </p>
  )
}

// The field wrapper: a left icon box divided from the control by a vertical
// rule, focus lifted onto the whole field. When `invalid`, the chrome turns
// orange — the icon stays put. Callers suppress `invalid` while the field is
// focused, so it reverts to normal chrome as the user types.
export function AuthFieldShell({
  icon: Icon,
  invalid,
  children,
}: {
  icon: LucideIcon
  invalid?: boolean
  children: ReactNode
}) {
  return (
    // 38px, matching the drawers' field height.
    // [&_input]:h-full: the borderless Input inside still bakes its own 42px,
    // and letting it overflow the shorter shell put its text off-centre.
    <div
      className={cn(
        'flex h-row items-center rounded-input border bg-input-bg transition-colors [&_input]:h-full',
        invalid ? AUTH_INVALID_BORDER : 'border-input focus-within:border-ring not-focus-within:hover:border-input-hover',
      )}
    >
      <span
        className={cn(
          'flex h-full w-11 shrink-0 items-center justify-center border-r',
          invalid ? cn(AUTH_INVALID_BORDER, AUTH_INVALID_ICON) : 'border-input text-foreground',
        )}
      >
        <Icon size={16} strokeWidth={ICON_STROKE} />
      </span>
      {children}
    </div>
  )
}
