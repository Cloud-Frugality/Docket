import { useEffect, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { EmptyState } from '@/components/shared/empty-state'
import { ToggleRow } from '@/components/shared/toggle-row'
import type { PanelProps } from '@/components/settings/panel'
import { PanelHeading } from '@/components/settings/panel-heading'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useSaveUploadChecks, useTeamsOverview } from '@/hooks/use-teams'
import { UPLOAD_CHECKS } from '@/lib/upload-checks'

/**
 * The checks made on every uploaded file before it is filed, for global
 * admins: what each one refuses, how it tells, and a switch to turn it off.
 */
export function UploadSecurityPanel({ open, onStateChange, actionsRef }: PanelProps) {
  const overview = useTeamsOverview(open)
  const save = useSaveUploadChecks()
  const saved = overview.data?.organisation.uploadChecksOff
  const [off, setOff] = useState<string[]>([])

  const reset = () => setOff(saved ?? [])
  useEffect(() => {
    reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, open])

  const dirty = !!saved && (off.length !== saved.length || off.some((key) => !saved.includes(key)))
  useEffect(() => onStateChange(dirty, save.isPending), [dirty, save.isPending, onStateChange])

  // The drawer's footer runs these.
  useEffect(() => {
    actionsRef.current = {
      save: () => save.mutate(off, { onError: (error) => notifyError(error instanceof Error ? error.message : 'Unable to save upload security.') }),
      cancel: reset,
    }
  })

  if (overview.isLoading) return <PanelSpinner />
  if (!saved) return <EmptyState title="Could not load upload security." hint="Check your connection and try again." />

  return (
    <>
      <PanelHeading title="Upload Security" hint="What every uploaded file is checked for before it is filed." />
      <div className="flex flex-col gap-3">
        <p className="text-helper text-muted-foreground">
          Each file is opened on the server as it arrives. One that fails a check is refused and deleted, and the person is told why. These checks look
          at how a file is built. They are not antivirus, and no file leaves your own systems to be checked.
        </p>
        {UPLOAD_CHECKS.map((check) => (
          <ToggleRow
            key={check.key}
            label={check.label}
            description={
              <>
                {check.what}
                <span className="mt-1 block">How: {check.how}</span>
              </>
            }
            checked={!off.includes(check.key)}
            onCheckedChange={(on) => setOff((prev) => (on ? prev.filter((key) => key !== check.key) : [...prev, check.key]))}
          />
        ))}
        <p className="text-helper text-muted-foreground">Switching a check off applies to new uploads. Files already stored are not checked again.</p>
      </div>
    </>
  )
}
