import { cn } from '@/lib/utils'
import { CHIP, CHIP_TONE } from '@/lib/ui-classes'
import type { DocumentStatus } from '@/lib/document-types'

/**
 * A file's status as a chip. Only Signed gets a colour, green, since signed
 * paper can't be removed. Draft and Final stay neutral, Draft a step quieter.
 */
export function DocumentStatusChip({ status, className }: { status: DocumentStatus; className?: string }) {
  return (
    <span
      className={cn(
        CHIP,
        status === 'Signed' ? CHIP_TONE.success : CHIP_TONE.neutral,
        status === 'Draft' && 'text-muted-foreground',
        className,
      )}
    >
      {status}
    </span>
  )
}
