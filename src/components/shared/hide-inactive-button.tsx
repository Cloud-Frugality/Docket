import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'


/**
 * Toggles hiding what can't be worked on. Like FoldAllButton, the label says
 * what the press does and both labels share a grid cell so the width holds.
 */
export function HideInactiveButton({
  hidden,
  onToggle,
  noun = 'Inactive',
  title = 'Closed engagements',
}: {
  hidden: boolean
  onToggle: () => void
  /** What's hidden, e.g. Inactive or Archived. */
  noun?: string
  /** What the noun covers, on hover. */
  title?: string
}) {
  const LABELS = [`Hide ${noun}`, `Show ${noun}`]
  const label = hidden ? LABELS[1] : LABELS[0]
  const Icon = hidden ? Eye : EyeOff
  return (
    <Button
      variant="ghost"
      size="sm"
      className={PANEL_BUTTON}
      aria-pressed={hidden}
      title={tr(title)}
      onClick={onToggle}
    >
      <Icon size={14} />
      <span className="grid">
        {LABELS.map((text) => (
          <span
            key={text}
            aria-hidden={text !== label || undefined}
            className={cn('col-start-1 row-start-1 whitespace-nowrap', text !== label && 'invisible')}
          >
            {text}
          </span>
        ))}
      </span>
    </Button>
  )
}
