import { useEffect, useState } from 'react'
import { Check, Lock, SlidersHorizontal, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet } from '@/components/shared/app-sheet'
import { BUTTON_CANCEL, BUTTON_SAVE, FormSection } from '@/components/shared/dialog-form'
import { getConsent, setConsent } from '@/lib/storage-consent'
import { useAiSettings } from '@/hooks/use-ai'

/**
 * What the app keeps in this browser. Essential storage has no switch, since
 * turning it off means signing out, and GDPR and POPIA only ask that it be
 * disclosed. The preferences switch really acts: declining wipes what's saved
 * and stops further writes at `prefStorage`. `firstRun` drops Cancel, since
 * there's no earlier choice to fall back to.
 */
export function PrivacyDrawer({
  open,
  onOpenChange,
  firstRun = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  firstRun?: boolean
}) {
  const stored = getConsent()
  const [preferences, setPreferences] = useState(stored?.preferences ?? true)
  // When the text assistant is configured, typed text leaves the app, so the panel has to say so.
  const ai = useAiSettings(open)
  const aiOn = ai.data?.configured === true

  // Re-seed on open so a drawer reopened after a decline shows the decline.
  useEffect(() => {
    if (open) setPreferences(getConsent()?.preferences ?? true)
  }, [open])

  function save() {
    setConsent(preferences)
    onOpenChange(false)
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={firstRun ? () => {} : onOpenChange}
      title="Privacy and Storage"
      subtitle="What this app keeps in your browser, and what you can switch off."
      width={520}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {/* No Cancel the first time: a consent panel you can dismiss is one nobody answers. */}
          {!firstRun && (
            <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          )}
          <Button type="button" className={BUTTON_SAVE} onClick={save}>
            {firstRun ? 'Save and Continue' : 'Save'}
          </Button>
        </SheetFooter>
      }
    >
      <div className="scrollbar-slim flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        {/* First, because it's what most people want to know. */}
        <div className="flex items-start gap-2.5 rounded-card border border-border bg-card px-4 py-3">
          <Check size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-success" />
          <div className="min-w-0">
            <p className="text-label text-foreground pb-2">This app sets no cookies</p>
            <p className="text-helper text-muted-foreground pb-2">
              It loads no third-party scripts and carries no analytics, advertising or tracking.
              Nothing about how you use it is recorded or shared with anyone.
              {aiOn ? ' The one thing that leaves the app is text you ask the assistant to tidy, described below.' : ''}
            </p>
          </div>
        </div>
        {aiOn && (
          <div className="flex items-start gap-2.5 rounded-card border border-border bg-card px-4 py-3">
            <Sparkles size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="text-label text-foreground pb-2">Text assistance sends text to Anthropic</p>
              <p className="text-helper text-muted-foreground pb-2">
                When you press a tidy-up button, the text in that field, and every feature request
                you submit, is sent to Anthropic (the company that runs the model) to be reworded,
                along with the short description of this organisation an administrator has written.
                Nothing else is sent, and nothing is sent until you use it. An administrator can
                switch the assistant off under Settings.
              </p>
            </div>
          </div>
        )}

        <FormSection label="Essential" />
        <div className="flex items-start gap-2.5 rounded-card border border-border bg-card px-4 py-3">
          <Lock size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-label text-foreground pb-2">Your signed-in session</p>
            <p className="text-helper text-muted-foreground pb-2">
              Keeps you signed in between visits and protects the account. This cannot be switched
              off, because switching it off means signing out.
            </p>
          </div>
        </div>

        <FormSection label="Preferences" />
        <div className="flex items-start gap-2.5 rounded-card border border-border bg-card px-4 py-3 transition-colors hover:border-muted-foreground/50">
          <SlidersHorizontal size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="text-label text-foreground pb-2">Remember your preferences</p>
            <p className="text-helper text-muted-foreground pb-2">
              Your theme, which cards are folded, how the dashboards are arranged, the filters you
              set, and a timer left running. Kept on this machine, and the layouts, folds and
              filters are also saved to your account so they follow you to another computer.
            </p>
            {/* Warn before the switch is saved rather than after. */}
            {!preferences && (
              <p className="mt-2 text-helper text-warning">
                Switching this off clears what is already saved, here and on your account. The app
                keeps working, it just starts fresh every visit, and a timer left running will not
                survive a reload.
              </p>
            )}
          </div>
          <Switch
            checked={preferences}
            onCheckedChange={setPreferences}
            aria-label="Remember my preferences"
            className="mt-0.5 shrink-0"
          />
        </div>
      </div>
    </AppSheet>
  )
}
