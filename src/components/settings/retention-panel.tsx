import { useEffect, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { EmptyState } from '@/components/shared/empty-state'
import { FIELD_INPUT, FIELD_INVALID_INPUT, NO_AUTOFILL } from '@/components/shared/dialog-form'
import { PanelHeading } from '@/components/settings/panel-heading'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import type { PanelProps } from '@/components/settings/panel'
import { useRetention, useSaveRetention } from '@/hooks/use-documents'
import { MAX_RETENTION_YEARS } from '@/lib/document-types'

// Whole years from 1 to the limit; blank means the type has no retention.
const validYears = (value: string) => value === '' || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_RETENTION_YEARS)

/**
 * How long an approved file of each type is kept. A file inside its period
 * can't be removed by anyone. Changing a period applies to files approved
 * from then on; one already approved keeps the date it was given.
 */
export function RetentionPanel({ open, onStateChange, actionsRef }: PanelProps) {
  const retention = useRetention(open)
  const save = useSaveRetention()
  // What has been typed, by type; a type not in here shows its saved value.
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [attempted, setAttempted] = useState(false)

  function reset() {
    setTyped({})
    setAttempted(false)
  }
  useEffect(reset, [open])

  const rows = (retention.data ?? []).map((r) => {
    const saved = r.years === null ? '' : String(r.years)
    const value = typed[r.documentType] ?? saved
    return { documentType: r.documentType, value, changed: value !== saved }
  })
  const changed = rows.filter((r) => r.changed)
  const dirty = changed.length > 0
  useEffect(() => onStateChange(dirty, save.isPending), [dirty, save.isPending, onStateChange])

  async function onSave() {
    setAttempted(true)
    if (changed.some((r) => !validYears(r.value))) return
    try {
      await save.mutateAsync(changed.map((r) => ({ documentType: r.documentType, years: r.value === '' ? null : Number(r.value) })))
      reset()
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save the retention periods.')
    }
  }
  // The drawer's footer runs these.
  useEffect(() => {
    actionsRef.current = { save: () => void onSave(), cancel: reset }
  })

  if (retention.isLoading) return <PanelSpinner />
  if (!retention.data) return <EmptyState title="Could not load the retention periods." hint="Check your connection and try again." />

  return (
    <>
      <PanelHeading title="Retention" hint="How many years an approved file of each type is kept." />
      <p className="mb-4 text-helper text-muted-foreground">
        Counted from the day a file is approved. Until then it can't be removed or deleted. Leave a type blank for no retention.
      </p>
      <div className="flex flex-col divide-y divide-border rounded-card border border-border">
        {rows.map((r) => {
          const invalid = attempted && !validYears(r.value)
          return (
            <label key={r.documentType} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-label text-foreground">{r.documentType}</span>
              <Input
                value={r.value}
                inputMode="numeric"
                placeholder="None"
                autoComplete={NO_AUTOFILL}
                maxLength={3}
                aria-invalid={invalid || undefined}
                className={cn(FIELD_INPUT, 'h-row! w-24 text-right tabular-nums', invalid && FIELD_INVALID_INPUT)}
                onChange={(e) => setTyped((prev) => ({ ...prev, [r.documentType]: e.target.value.trim() }))}
              />
              <span className="w-10 text-helper text-muted-foreground">Years</span>
            </label>
          )
        })}
      </div>
      {attempted && changed.some((r) => !validYears(r.value)) && (
        <p className="mt-3 text-helper text-error">{`A retention period is a whole number of years from 1 to ${MAX_RETENTION_YEARS}.`}</p>
      )}
    </>
  )
}
