import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { SheetClose, SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { BUTTON_SAVE } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { useTemplateVersions } from '@/hooks/use-templates'
import { formatInstantDate } from '@/lib/format'

/**
 * A template's published versions, newest first. Each is frozen, so this is
 * also the answer to "what did that document's template say".
 */
export function VersionsDrawer({
  open,
  onOpenChange,
  templateId,
  currentVersion,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  templateId: string
  currentVersion: number
}) {
  const versions = useTemplateVersions(open ? templateId : null)
  const list = versions.data ?? []

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Versions"
      subtitle="Every published version, unchanged since. New documents use the latest."
      width={608}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <SheetClose asChild>
            <Button type="button" className={BUTTON_SAVE}>
              Done
            </Button>
          </SheetClose>
        </SheetFooter>
      }
    >
      <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {versions.isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Spinner />
          </div>
        ) : versions.isError && versions.data === undefined ? (
          <EmptyState title="Could not load the versions." hint="Check your connection and try again." />
        ) : (
          <div className="overflow-hidden rounded-card border border-border">
            <table className="w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className={cn(TABLE_TH, 'w-[110px]')}>Version</th>
                  <th className={cn(TABLE_TH, 'w-[140px]')}>Published</th>
                  <th className={TABLE_TH}>By</th>
                </tr>
              </thead>
              <tbody>
                {list.length === 0 ? (
                  <tr>
                    <td colSpan={3} className={TABLE_EMPTY}>
                      Not published yet.
                    </td>
                  </tr>
                ) : (
                  list.map((v) => (
                    <tr key={v.version} className={TABLE_TR}>
                      <td className={cn(TABLE_TD, 'py-1.5')}>
                        v{v.version}
                        {v.version === currentVersion && <span className="text-muted-foreground"> (in use)</span>}
                      </td>
                      <td className={cn(TABLE_TD, 'py-1.5')}>{formatInstantDate(v.publishedAtUtc)}</td>
                      <td className={cn(TABLE_TD, 'py-1.5')}>{v.publishedByDisplayName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppSheet>
  )
}
