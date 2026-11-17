import type { CSSProperties } from "react"
import { CircleAlert } from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

// Adapted from the shadcn `sonner` registry component. Upstream reads the active
// theme from `next-themes`; this app ships dark only (see index.html), so it's
// pinned. Colors resolve from the design tokens in src/index.css.
function Toaster({ ...props }: ToasterProps) {
  return (
    <Sonner
      theme="dark"
      // Anchored top-right, sized to its content (see --width / max-w below).
      position="top-right"
      className="toaster group max-w-[min(90vw,440px)]"
      // Orange (warning-token) icon on the error toast, matching the field hints.
      icons={{ error: <CircleAlert size={16} strokeWidth={1.5} className="text-warning" /> }}
      toastOptions={{
        classNames: {
          // Content-width, with a cap so a long message wraps rather than running
          // off screen; icon + text sit left-aligned. `!` on the size — sonner
          // sets font-size:13px on the toast at (0,2,0).
          toast: "max-w-[min(90vw,440px)] text-button!",
          // `!` is required: sonner's `[data-sonner-toast][data-styled='true'] [data-title]`
          // sets font-weight:500 at specificity (0,3,0) and out-ranks a plain class.
          title: "font-normal!",
          description: "font-normal!",
        },
      }}
      style={
        {
          // max-content (not fit-content) so short messages sit on one line —
          // fit-content shrank the toast to min-content and stacked it vertically.
          // The max-w cap above wraps genuinely long messages.
          "--width": "max-content",
          // Match the forms: card background (#191A1B) + the standard border.
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-card)",
          
        } as CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
