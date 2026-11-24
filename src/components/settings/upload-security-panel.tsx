import { Fragment, useEffect, useState } from 'react'
import { ChevronDown, ShieldCheck } from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { FormSection } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
import { ToggleRow } from '@/components/shared/toggle-row'
import type { PanelProps } from '@/components/settings/panel'
import { PanelHeading } from '@/components/settings/panel-heading'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useSaveUploadChecks, useTeamsOverview } from '@/hooks/use-teams'
import { UPLOAD_CHECK_GROUPS, UPLOAD_CHECKS } from '@/lib/upload-checks'

/**
 * The checks made on every uploaded file before it is filed, for global
 * admins: what each one refuses, how it tells, and a switch to turn it off.
 */
export function UploadSecurityPanel({ open, onStateChange, actionsRef }: PanelProps) {
  const overview = useTeamsOverview(open)
  const save = useSaveUploadChecks()
  const saved = overview.data?.organisation.uploadChecksOff
  const [off, setOff] = useState<string[]>([])
  // The checks whose "how this works" is open.
  const [shown, setShown] = useState<string[]>([])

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
      {/* Set apart from the switches: it is about all of them. */}
      <div className="mb-6 flex items-start gap-3 rounded-badge border-l-2 border-primary bg-primary/10 px-4 py-3">
        <ShieldCheck size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-primary" />
        <p className="text-helper text-muted-foreground">
          Each file is opened on the server as it arrives. One that fails a check is refused and deleted, and the person is told why. These checks look
          at how a file is built. They are not antivirus, and no file leaves your own systems to be checked.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        {UPLOAD_CHECK_GROUPS.map((group) => (
          <Fragment key={group}>
            <FormSection label={group} />
            {UPLOAD_CHECKS.filter((check) => check.group === group).map((check) => (
              <ToggleRow
                key={check.key}
                label={check.label}
                description={
                  <>
                    {check.what}
                    {/* The detail is a click away, so the list stays short enough to take in. */}
                    <button
                      type="button"
                      aria-expanded={shown.includes(check.key)}
                      onClick={() => setShown((prev) => (prev.includes(check.key) ? prev.filter((key) => key !== check.key) : [...prev, check.key]))}
                      className="mt-2.5 flex cursor-pointer items-center gap-1 text-helper text-muted-foreground transition-colors hover:text-foreground"
                    >
                      How This Works
                      <ChevronDown size={12} strokeWidth={1.5} className={cn('transition-transform', shown.includes(check.key) && 'rotate-180')} />
                    </button>
                    {shown.includes(check.key) && <span className="mt-1 block">{check.how}</span>}
                  </>
                }
                checked={!off.includes(check.key)}
                onCheckedChange={(on) => setOff((prev) => (on ? prev.filter((key) => key !== check.key) : [...prev, check.key]))}
              />
            ))}
          </Fragment>
        ))}
      </div>
    </>
  )
}
