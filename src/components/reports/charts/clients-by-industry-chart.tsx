import { useMemo } from 'react'
import { DonutChartTemplate } from '@/components/charts/templates/donut-chart'
import { clientMatches, reportCardFilter, type ChartFilter } from '@/components/reports/chart-scaffolding'
import { useClients } from '@/hooks/use-clients'
import { tr } from '@/lib/terms'

// Active client base by industry, total in the middle. The donut look (and the
// fold past eight slices) is the template's; this only counts.
export function ClientsByIndustryChart({ filter }: { filter: ChartFilter }) {
  const { filters } = filter
  const clients = useClients()

  const data = useMemo(() => {
    const counts = new Map<string, number>()
    for (const client of clients.data ?? []) {
      if (client.isArchived || !clientMatches(client, filters)) continue
      counts.set(client.industry, (counts.get(client.industry) ?? 0) + 1)
    }
    return Array.from(counts, ([label, value]) => ({ label, value }))
  }, [clients.data, filters])

  // A headcount of active clients per industry, so only the two client-level
  // dimensions narrow it (clientMatches above): which clients are counted, and
  // which sectors. The date dimension would do nothing here, so the popover
  // never offers it.
  return (
    <DonutChartTemplate
      filter={reportCardFilter(filter, ['client', 'industry'])}
      title={tr('Active Clients by Industry')}
      subtitle={tr('Where the active client base sits, sector by sector.')}
      loading={clients.isLoading}
      data={data}
      valueLabel={tr('Clients')}
      centerLabel={tr('Active Clients')}
    />
  )
}
