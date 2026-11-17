import { cn } from '@/lib/utils'

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'neutral'

const TONE_CLASS: Record<StatusTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
  info: 'bg-info',
  neutral: 'bg-muted-foreground',
}

export function StatusDot({ tone, label, className }: { tone: StatusTone; label: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-label', className)}>
      <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', TONE_CLASS[tone])} />
      {label}
    </span>
  )
}
