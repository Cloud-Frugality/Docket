import { EmptyState } from '@/components/shared/empty-state'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useDocumentHistory } from '@/hooks/use-documents'
import type { RegisterRecord } from '@/lib/api/documents'
import { DOCUMENT_EVENT_LABELS } from '@/lib/document-types'
import { formatDateTime } from '@/lib/format'

/**
 * Everything that has happened to a file, every version of it, newest first:
 * who did what and when. It starts from when history began being kept, so an
 * older file's first lines are missing.
 */
export function FileHistoryPanel({ record, familyId }: { record: RegisterRecord; familyId: string }) {
  const query = useDocumentHistory(record, familyId)
  if (query.isLoading) return <PanelSpinner />
  if (!query.data) return <EmptyState title="Could not load the history." hint="Check your connection and try again." />
  if (query.data.length === 0) return <EmptyState title="Nothing recorded yet." hint="What happens to this file from now on is listed here." />

  return (
    <ol className="flex flex-col">
      {query.data.map((event) => (
        <li key={event.id} className="flex items-baseline gap-3 border-b border-border py-2.5 last:border-b-0">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-body text-foreground">
              {/* A known action reads by its label; one this build doesn't know still shows. */}
              {DOCUMENT_EVENT_LABELS[event.action] ?? event.action} by {event.actorDisplayName ?? 'the nightly clean-up'}
            </span>
            {event.detail && <span className="text-helper break-words text-muted-foreground">{event.detail}</span>}
          </span>
          <span className="shrink-0 text-helper text-muted-foreground tabular-nums">{formatDateTime(event.atUtc)}</span>
        </li>
      ))}
    </ol>
  )
}
