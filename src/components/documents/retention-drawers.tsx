import { useId, useState } from 'react'
import { addDays } from 'date-fns'
import { Textarea } from '@/components/ui/textarea'
import { AppSheet } from '@/components/shared/app-sheet'
import { DateField } from '@/components/shared/date-fields'
import { FIELD_INPUT, FIELD_INVALID_INPUT, useResetOnOpen } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { Footer } from '@/components/documents/folder-drawers'
import type { RegisterDocument } from '@/lib/api/documents'
import { cn } from '@/lib/utils'

// Matches the server's limit.
const MAX_DISPOSAL_REASON = 500

const named = (files: RegisterDocument[]) => (files.length === 1 ? `"${files[0].fileName}"` : `${files.length} documents`)

/** Takes the reason for destroying files past their retention. The page confirms before anything goes. */
export function DisposeDrawer({
  open,
  onOpenChange,
  files,
  saving,
  onDispose,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  files: RegisterDocument[]
  saving: boolean
  onDispose: (reason: string) => void
}) {
  const formId = useId()
  const [reason, setReason] = useState('')
  const [attempted, setAttempted] = useState(false)
  useResetOnOpen(open, () => {
    setReason('')
    setAttempted(false)
  })
  const invalid = attempted && !reason.trim()

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={files.length > 1 ? 'Dispose of Documents' : 'Dispose of Document'}
      subtitle={`${named(files)}, past retention.`}
      width={420}
      unsavedValue={reason}
      footer={<Footer formId={formId} saving={saving} label="Dispose" onCancel={() => onOpenChange(false)} />}
    >
      <form
        id={formId}
        className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault()
          setAttempted(true)
          if (reason.trim()) onDispose(reason.trim())
        }}
      >
        <p className="text-body text-muted-foreground">
          Disposal deletes a file for good, with every version of it. The reason you give is kept on the disposal record.
        </p>
        <FilterField label="Reason" required htmlFor={`${formId}-reason`}>
          <Textarea
            id={`${formId}-reason`}
            autoFocus
            value={reason}
            rows={4}
            maxLength={MAX_DISPOSAL_REASON}
            placeholder="Why these can go, such as the retention period ending."
            aria-invalid={invalid || undefined}
            className={cn(FIELD_INPUT, 'scrollbar-slim', invalid && FIELD_INVALID_INPUT)}
            onChange={(e) => setReason(e.target.value)}
          />
        </FilterField>
      </form>
    </AppSheet>
  )
}

/** Picks a later day to keep files until, instead of disposing of them. */
export function ExtendRetentionDrawer({
  open,
  onOpenChange,
  files,
  saving,
  onExtend,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  files: RegisterDocument[]
  saving: boolean
  onExtend: (retainUntil: string) => void
}) {
  const formId = useId()
  const [until, setUntil] = useState('')
  const [attempted, setAttempted] = useState(false)
  useResetOnOpen(open, () => {
    setUntil('')
    setAttempted(false)
  })
  const invalid = attempted && !until

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Extend Retention"
      subtitle={`${named(files)}, kept for longer.`}
      width={420}
      unsavedValue={until}
      footer={<Footer formId={formId} saving={saving} label="Extend Retention" onCancel={() => onOpenChange(false)} />}
    >
      <form
        id={formId}
        className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-5"
        onSubmit={(e) => {
          e.preventDefault()
          setAttempted(true)
          if (until) onExtend(until)
        }}
      >
        <p className="text-body text-muted-foreground">Until that day a file can't be removed or disposed of. It comes back here for review when the day arrives.</p>
        <FilterField label="Keep Until" required htmlFor={`${formId}-until`}>
          <DateField
            id={`${formId}-until`}
            value={until}
            onChange={setUntil}
            placeholder="Select Date"
            invalid={invalid}
            // Retention only moves forward, to a day after today.
            disabled={{ before: addDays(new Date(), 1) }}
            endMonth={new Date(new Date().getFullYear() + 100, 11)}
            triggerClassName="h-row"
          />
        </FilterField>
      </form>
    </AppSheet>
  )
}
