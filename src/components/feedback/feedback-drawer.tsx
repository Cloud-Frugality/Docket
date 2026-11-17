import { useCallback, useId, useState } from 'react'
import { Bug, Lightbulb } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { SectionMenu } from '@/components/shared/section-menu'
import { BUTTON_CANCEL, BUTTON_SAVE, useResetOnOpen } from '@/components/shared/dialog-form'
import { LogBugPanel } from '@/components/feedback/log-bug-panel'
import { RequestFeaturePanel } from '@/components/feedback/request-feature-panel'

type Section = 'bug' | 'feature'
type PanelState = { value: string; pending: boolean }

/**
 * Feedback: logging a defect and requesting a feature, one section each. A
 * section the caller can't use is absent.
 */
export function FeedbackDrawer({
  open,
  onOpenChange,
  canLogBug,
  canRequestFeature,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canLogBug: boolean
  canRequestFeature: boolean
}) {
  const sections = [
    ...(canLogBug ? ([{ key: 'bug', label: 'Log a Defect', icon: Bug }] as const) : []),
    ...(canRequestFeature ? ([{ key: 'feature', label: 'Request a Feature', icon: Lightbulb }] as const) : []),
  ]
  const [picked, setPicked] = useState<Section>('bug')
  // Each opening starts on the first section the caller has.
  useResetOnOpen(open, () => setPicked(sections[0]?.key ?? 'bug'))
  const section = sections.some((s) => s.key === picked) ? picked : (sections[0]?.key ?? 'bug')

  const bugFormId = useId()
  const featureFormId = useId()
  // What each form holds, so the footer and the discard prompt can follow it.
  const [states, setStates] = useState<Partial<Record<Section, PanelState>>>({})
  const markBug = useCallback((value: string, pending: boolean) => setStates((prev) => ({ ...prev, bug: { value, pending } })), [])
  const markFeature = useCallback((value: string, pending: boolean) => setStates((prev) => ({ ...prev, feature: { value, pending } })), [])
  const pending = !!states[section]?.pending
  const close = () => onOpenChange(false)

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      // Escape or a backdrop click asks before dropping what either form holds.
      unsavedValue={[states.bug?.value, states.feature?.value]}
      title="Feedback"
      subtitle="Report a problem or ask for something new."
      width={820}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={section === 'bug' ? bugFormId : featureFormId}
            className={BUTTON_SAVE}
            disabled={pending}
          >
            {pending ? <Spinner /> : section === 'bug' ? 'Log Defect' : 'Submit Request'}
          </Button>
        </SheetFooter>
      }
    >
      <div className="flex min-h-0 flex-1">
        <SectionMenu label="Feedback sections" sections={sections} section={section} onSection={setPicked} />
        {/* Both forms stay mounted, so moving between them keeps what was typed. */}
        <div className="scrollbar-slim min-w-0 flex-1 overflow-y-auto px-5 py-5">
          {canLogBug && (
            <div hidden={section !== 'bug'}>
              <LogBugPanel open={open} formId={bugFormId} onDone={close} onStateChange={markBug} />
            </div>
          )}
          {canRequestFeature && (
            <div hidden={section !== 'feature'}>
              <RequestFeaturePanel open={open} formId={featureFormId} onDone={close} onStateChange={markFeature} />
            </div>
          )}
        </div>
      </div>
    </AppSheet>
  )
}
