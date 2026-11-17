import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { format, parseISO } from 'date-fns'
import { cn } from '@/lib/utils'
import { usePermissions } from '@/hooks/use-permissions'
import { useCurrentTeam } from '@/context/team-context'
import { useDocumentDashboard } from '@/hooks/use-generated-documents'
import { APPROVAL_STEP_LABELS, GENERATED_DOCUMENT_STATUS_LABELS, GENERATED_DOCUMENT_STATUSES, LANDING_PAGES } from '@/lib/constants'
import { seriesColor } from '@/lib/chart-palette'
import { formatInstantDate } from '@/lib/format'
import { PANEL_PADDING } from '@/lib/ui-classes'
import { EmptyState } from '@/components/shared/empty-state'
import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { StatusDot } from '@/components/shared/status-dot'
import { ChartCard } from '@/components/reports/chart-scaffolding'
import { DonutChartTemplate } from '@/components/charts/templates/donut-chart'
import { StackedBarChartTemplate } from '@/components/charts/templates/stacked-bar-chart'
import { GENERATED_STATUS_TONE } from '@/components/documents/generated-document-card'
import type { GeneratedDocument } from '@/lib/api/generated-documents'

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

function Dashboard() {
  const navigate = useNavigate()
  const { currentTeamId, currentTeam } = useCurrentTeam()
  const query = useDocumentDashboard(currentTeamId)
  const data = query.data
  const loading = query.isLoading

  const statusData = GENERATED_DOCUMENT_STATUSES.map((s) => ({ label: GENERATED_DOCUMENT_STATUS_LABELS[s], value: data?.byStatus[s] ?? 0 })).filter(
    (d) => d.value > 0,
  )
  // Categories in order of how many documents they hold, so colours stay put.
  const { months, series } = useMemo(() => {
    const totals = new Map<string, number>()
    for (const row of data?.perMonth ?? []) for (const [c, n] of Object.entries(row.counts)) totals.set(c, (totals.get(c) ?? 0) + n)
    const categories = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c)
    return {
      series: categories.map((c, i) => ({ key: c, label: c, color: seriesColor(i) })),
      months: (data?.perMonth ?? []).map((row) => ({ label: format(parseISO(`${row.month}-01`), 'MMM'), ...row.counts })),
    }
  }, [data?.perMonth])
  const anyStarted = series.length > 0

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
                subtitle="Documents waiting on a decision from you."
                loading={loading}
                documents={data?.awaitingMe ?? []}
                emptyMessage="Nothing is waiting on you."
                detail={(d) => APPROVAL_STEP_LABELS[(d as GeneratedDocument & { step: 'content' | 'value' }).step]}
                onOpen={(id) => navigate(`/documents/${id}`)}
              />
            </div>
            <div className="h-80">
              <DocumentList
                title={currentTeam ? `Recent in ${currentTeam.name}` : 'Recent Documents'}
                subtitle="The team's latest documents, last changed first."
                loading={loading}
                documents={data?.recent ?? []}
                emptyMessage={currentTeam ? 'This team has no documents yet.' : 'Pick a team to see its documents.'}
                detail={(d) => formatInstantDate(d.updatedAtUtc)}
                onOpen={(id) => navigate(`/documents/${id}`)}
              />
            </div>
            <div className="h-80">
              <DonutChartTemplate
                title="Documents by Status"
                subtitle="Every document you can see, by where it stands."
                loading={loading}
                data={statusData}
                valueLabel="Documents"
                centerLabel="Documents"
              />
            </div>
            <div className="h-80">
              <ChartCard
                title="Days to Approval"
                subtitle="From starting a document to its value sign-off, on average."
                filter={null}
                shape="rows"
                entrance="none"
                loading={loading}
                empty={!data?.approvedCount}
                emptyMessage="No document has been approved yet."
              >
                <div className="flex h-full flex-col items-center justify-center gap-1">
                  <span className="text-page-heading text-foreground tabular-nums">{data?.averageDaysToApproval ?? '-'}</span>
                  <span className="text-helper text-muted-foreground">
                    {`Days, across ${data?.approvedCount ?? 0} approved ${data?.approvedCount === 1 ? 'document' : 'documents'}`}
                  </span>
                </div>
              </ChartCard>
            </div>
            <div className="h-96 lg:col-span-2">
              <StackedBarChartTemplate
                title="Documents Started per Month"
                subtitle="The last twelve months, split by category."
                loading={loading}
                data={anyStarted ? months : []}
                xKey="label"
                series={series}
                emptyMessage="No documents started in the last twelve months."
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// A short list in a chart card's frame: each row opens its document.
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
  documents: readonly GeneratedDocument[]
  emptyMessage: string
  detail: (doc: GeneratedDocument) => string
  onOpen: (id: string) => void
}) {
  return (
    <ChartCard title={title} subtitle={subtitle} filter={null} shape="rows" entrance="none" loading={loading} empty={documents.length === 0} emptyMessage={emptyMessage}>
      <div className="scrollbar-slim flex h-full flex-col divide-y divide-border overflow-y-auto">
        {documents.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => onOpen(d.id)}
            className="flex cursor-pointer items-center gap-3 py-2 text-left transition-colors hover:bg-surface-raised"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-label text-foreground">{d.title}</span>
              <span className="truncate text-helper text-muted-foreground">{[d.referenceNumber, d.clientName, detail(d)].filter(Boolean).join(', ')}</span>
            </span>
            <StatusDot tone={GENERATED_STATUS_TONE[d.status]} label={GENERATED_DOCUMENT_STATUS_LABELS[d.status]} />
          </button>
        ))}
      </div>
    </ChartCard>
  )
}
