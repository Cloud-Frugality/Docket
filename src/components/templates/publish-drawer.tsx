import { notifyError } from '@/lib/notify'
import { Button } from '@/components/ui/button'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { AlertBanner } from '@/components/shared/alert-banner'
import { BUTTON_CANCEL, BUTTON_SAVE, FormSection } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
import { usePublishPreview, usePublishTemplate } from '@/hooks/use-templates'

/**
 * The publish confirmation: what changed since the last version, and anything
 * that stops it publishing. Documents made earlier keep the version they were
 * made from.
 */
export function PublishDrawer({
  open,
  onOpenChange,
  templateId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  templateId: string
}) {
  const preview = usePublishPreview(open ? templateId : null)
  const publish = usePublishTemplate()
  const blockers = preview.data?.blockers ?? []

  async function confirm() {
    try {
      await publish.mutateAsync(templateId)
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to publish the template.')
    }
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={preview.data ? `Publish Version ${preview.data.nextVersion}` : 'Publish'}
      subtitle="New documents use the published version. Documents already made keep theirs."
      width={608}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            className={BUTTON_SAVE}
            disabled={publish.isPending || preview.isLoading || blockers.length > 0}
            onClick={() => void confirm()}
          >
            {publish.isPending ? <Spinner /> : 'Publish'}
          </Button>
        </SheetFooter>
      }
    >
      <div className="scrollbar-slim flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
        {preview.isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Spinner />
          </div>
        ) : preview.isError && preview.data === undefined ? (
          <EmptyState title="Could not check the template." hint="Check your connection and try again." />
        ) : (
          <>
            {blockers.length > 0 && (
              <AlertBanner title="Fix these before publishing">
                <span className="flex flex-col gap-1">
                  {blockers.map((b) => (
                    <span key={b}>{b}</span>
                  ))}
                </span>
              </AlertBanner>
            )}
            <FormSection label="Changes Since the Last Version" />
            <ul className="flex flex-col gap-1.5 text-body text-foreground">
              {(preview.data?.changes ?? []).map((c) => (
                <li key={c} className="rounded-card border border-border bg-card px-3 py-2">
                  {c}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </AppSheet>
  )
}
