import { Fragment, type FormEvent, type ReactNode } from 'react'
import { ChevronRight, Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ALERT_TITLE, AlertBanner, useSurfaceAlert } from '@/components/shared/alert-banner'
import { useTheme } from '@/context/theme-context'

/**
 * The one shell every sign-in screen is drawn in: a centred card in the drawer
 * anatomy, 520 wide, with the drawer header, 38px fields and footer.
 */

/** Where a screen sits in its flow: the trail the wizards use. */
export interface AuthStep {
  steps: readonly string[]
  current: number
}

export function AuthShell({
  title,
  subtitle,
  step,
  onSubmit,
  footer,
  children,
  className,
}: {
  title: string
  subtitle?: ReactNode
  step?: AuthStep
  /** When set, the shell is a real <form> so Enter submits. */
  onSubmit?: (e: FormEvent) => void
  footer: ReactNode
  children: ReactNode
  /** Enter/exit animation on the panel itself. */
  className?: string
}) {
  const Panel = onSubmit ? 'form' : 'div'
  // A failure on this screen shows here, under the step trail, rather than as a
  // corner toast (src/lib/notify.ts). Cleared as the person edits.
  const [alert, setAlert] = useSurfaceAlert(true)
  const { theme, setTheme } = useTheme()
  const ThemeIcon = theme === 'dark' ? Sun : Moon
  const themeLabel = theme === 'dark' ? 'Light Theme' : 'Dark Theme'
  return (
    <div className="relative flex min-h-svh items-center justify-center bg-background p-4">
      {/* The theme belongs to the page, not the form, so it sits in the corner. */}
      <button
        type="button"
        aria-label={themeLabel}
        title={themeLabel}
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        className="absolute top-4 right-4 text-muted-foreground transition-colors hover:text-foreground"
      >
        <ThemeIcon size={18} strokeWidth={1.5} />
      </button>
      <Panel
        {...(onSubmit ? { noValidate: true, autoComplete: 'off', onSubmit } : {})}
        onChangeCapture={alert ? () => setAlert(null) : undefined}
        className={cn(
          'flex max-h-[calc(100svh-32px)] w-full max-w-[520px] flex-col overflow-hidden rounded-card border border-border bg-card text-card-foreground',
          className,
        )}
      >
        {/* AppSheet's header, except the subtitle wraps (here it is the
            instruction) and sits 4px under the title. */}
        <div className="shrink-0 border-b border-border px-5 py-4.5">
          <h1 className="text-body font-normal text-foreground">{title}</h1>
          {subtitle && <p className="mt-1 text-helper text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-6">
          {step && <AuthSteps step={step} />}
          {alert && (
            <AlertBanner title={ALERT_TITLE} action={alert.action} onDismiss={() => setAlert(null)}>
              {alert.message}
            </AlertBanner>
          )}
          {children}
        </div>
        <div className="flex shrink-0 flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {footer}
        </div>
      </Panel>
    </div>
  )
}

/** The wizards' breadcrumb: steps behind and ahead read muted, the current one
 *  reads at full strength. Not clickable: a sign-in step cannot be revisited. */
function AuthSteps({ step }: { step: AuthStep }) {
  return (
    <nav aria-label="Progress" className="flex h-4 shrink-0 items-center gap-1.5 text-helper">
      {step.steps.map((label, i) => (
        <Fragment key={label}>
          {i > 0 && <ChevronRight size={12} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />}
          <span
            aria-current={i === step.current ? 'step' : undefined}
            className={
              i === step.current
                ? 'text-foreground'
                : i < step.current
                  ? 'text-muted-foreground'
                  : 'text-muted-foreground/60'
            }
          >
            {label}
          </span>
        </Fragment>
      ))}
    </nav>
  )
}
