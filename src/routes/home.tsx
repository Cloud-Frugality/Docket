import { useState } from 'react'
import { Download } from 'lucide-react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { usePermissions } from '@/hooks/use-permissions'
import { useDocumentDashboard } from '@/hooks/use-documents'
import { LANDING_PAGES } from '@/lib/constants'
import { APPROVAL_STATES, APPROVAL_STATE_LABELS } from '@/lib/document-types'
import { formatInstantDate } from '@/lib/format'
import { PANEL_BUTTON, PANEL_PADDING } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'
import { EmptyState } from '@/components/shared/empty-state'
import { PageLoading } from '@/components/shared/page-loading'
import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { DocumentDetailsDrawer } from '@/components/shared/document-details-drawer'
import { FormSection, ReadOnlyValue } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { ChartCard } from '@/components/reports/chart-scaffolding'
import { DonutChartTemplate } from '@/components/charts/templates/donut-chart'
import { FileApprovalPanel } from '@/components/documents/file-approval-panel'
import { getRegisterDocumentUrl, type RegisterDocument } from '@/lib/api/documents'

const CHART_GRID = 'grid grid-cols-1 gap-4 lg:grid-cols-2'

// The dashboard for anyone who can read documents. A user whose roles grant
// nothing readable is told so here rather than bouncing between 403s.
export default function HomeRoute() {
  const { can } = usePermissions()
  const canReadAnything = LANDING_PAGES.some((p) => can(p.entity, 'read'))

  if (can('Documents', 'read')) return <Dashboard />
  return canReadAnything ? (
    <EmptyState title="Welcome" hint="Pick a page from the menu on the left to get started." />
  ) : (
    <EmptyState
      title="Your account doesn't have access to anything yet."
      hint="Ask an administrator to assign you an access role, then sign in again."
    />
  )
}

async function download(doc: RegisterDocument) {
  try {
    // A signed URL, good for a minute: the buckets are private.
    const { url } = await getRegisterDocumentUrl(doc.record, doc.id)
    window.open(url, '_blank', 'noopener,noreferrer')
  } catch (error) {
    notifyError(error instanceof Error ? error.message : 'Unable to open that document.')
  }
}

function Dashboard() {
  const query = useDocumentDashboard()
  const data = query.data
  const loading = query.isLoading
  const [open, setOpen] = useState<RegisterDocument | null>(null)
  // Held through the drawer's close, so it doesn't blank as it slides away.
  const [lastOpen, setLastOpen] = useState<RegisterDocument | null>(null)
  if (open && open !== lastOpen) setLastOpen(open)
  const shown = open ?? lastOpen

  const stateData = APPROVAL_STATES.map((s) => ({ label: APPROVAL_STATE_LABELS[s], value: data?.byState[s] ?? 0 })).filter((d) => d.value > 0)

  // One wait for the whole dashboard, rather than a spinner a card.
  if (loading) return <PageLoading />

  return (
    <div className="-m-6 h-svh">
      <div className={cn('scrollbar-slim flex h-full flex-col gap-4 overflow-y-auto', PANEL_PADDING)}>
        <PanelBreadcrumb crumbs={[{ label: 'Home' }]} />
        {query.isError && !data ? (
          <EmptyState title="Could not load the dashboard." hint="Check your connection and try again." />
        ) : (
          <div className={CHART_GRID}>
            <div className="h-80">
              <DocumentList
                title="Awaiting My Approval"
                subtitle="Files waiting on a decision from you, oldest first."
                loading={loading}
                documents={data?.awaitingMe ?? []}
                emptyMessage="Nothing is waiting on you."
                detail={(d) => `Uploaded by ${d.uploadedByDisplayName}`}
                onOpen={setOpen}
              />
            </div>
            <div className="h-80">
              <DocumentList
                title="Recently Added"
                subtitle="The latest files you can see."
                loading={loading}
                documents={data?.recent ?? []}
                emptyMessage="No files have been added yet."
                detail={(d) => formatInstantDate(d.createdAtUtc)}
                onOpen={setOpen}
              />
            </div>
            <div className="h-80 lg:col-span-2">
              <DonutChartTemplate
                title="Documents by Approval"
                subtitle={`Every file you can see, by where its approval stands. On hold: ${data?.onHold ?? 0}.`}
                loading={loading}
                data={stateData}
                valueLabel="Documents"
                centerLabel="Documents"
              />
            </div>
          </div>
        )}
      </div>

      <DocumentDetailsDrawer
        open={!!open}
        onOpenChange={(next) => !next && setOpen(null)}
        record={shown?.record ?? 'engagement'}
        recordId={shown?.recordId}
        document={shown}
        // Home only reads and decides; details change on the Documents page.
        readOnly
        context={
          shown && (
            <>
              <FormSection label={tr('Client and Record')} />
              <FilterField label={tr('Client')}>
                <ReadOnlyValue>
                  <span className="truncate">{shown.clientName}</span>
                </ReadOnlyValue>
              </FilterField>
              <FilterField label="Filed On">
                <ReadOnlyValue>
                  <span className="truncate">{shown.record === 'client' ? tr('The client') : shown.recordName}</span>
                </ReadOnlyValue>
              </FilterField>
            </>
          )
        }
        approval={
          shown && (
            <>
              <div className="flex justify-end">
                <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => void download(shown)}>
                  <Download size={14} />
                  Download
                </Button>
              </div>
              <FileApprovalPanel record={shown.record} documentId={shown.id} />
            </>
          )
        }
        saving={false}
        onSubmit={async () => {}}
      />
    </div>
  )
}

// A short list in a chart card's frame: each row opens its file.
function DocumentList({
  title,
  subtitle,
  loading,
  documents,
  emptyMessage,
  detail,
  onOpen,
}: {
  title: string
  subtitle: string
  loading: boolean
  documents: readonly RegisterDocument[]
  emptyMessage: string
  detail: (doc: RegisterDocument) => string
  onOpen: (doc: RegisterDocument) => void
}) {
  return (
    <ChartCard title={title} subtitle={subtitle} filter={null} shape="rows" entrance="none" loading={loading} empty={documents.length === 0} emptyMessage={emptyMessage}>
      <div className="scrollbar-slim flex h-full flex-col divide-y divide-border overflow-y-auto">
        {documents.map((d) => (
          <button
            key={`${d.record}-${d.id}`}
            type="button"
            onClick={() => onOpen(d)}
            className="flex cursor-pointer items-center gap-3 py-2 text-left transition-colors hover:bg-surface-raised"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-label text-foreground">{d.fileName}</span>
              <span className="truncate text-helper text-muted-foreground">
                {[d.documentType, d.record === 'client' ? d.clientName : d.recordName, detail(d)].filter(Boolean).join(', ')}
              </span>
            </span>
            <span className="shrink-0 text-helper text-muted-foreground">{APPROVAL_STATE_LABELS[d.approvalState]}</span>
          </button>
        ))}
      </div>
    </ChartCard>
  )
}
