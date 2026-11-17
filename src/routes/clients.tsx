import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { PanelBreadcrumb, type Crumb } from '@/components/shared/panel-breadcrumb'
import { useClients } from '@/hooks/use-clients'
import { useIsMobile } from '@/hooks/use-mobile'
import { ClientsPanel } from '@/components/clients/clients-panel'
import { EngagementsPanel } from '@/components/clients/engagements-panel'
import { tr } from '@/lib/terms'

// Clients, then one client's engagements, in the URL (/clients/:clientId), so
// a refresh keeps the place and it can be sent as a link.
export default function ClientsRoute() {
  const navigate = useNavigate()
  const params = useParams<{ clientId?: string }>()
  const selectedClientId = params.clientId ?? null
  const isMobile = useIsMobile()

  // Cached by the panels, so naming the crumb costs no extra request.
  const clientsQuery = useClients()

  // A stale or mistyped URL falls back up a level instead of rendering an
  // empty panel forever; the id is only judged once its list has loaded.
  useEffect(() => {
    if (!selectedClientId || !clientsQuery.data) return
    if (!clientsQuery.data.some((c) => c.id === selectedClientId)) navigate('/clients', { replace: true })
  }, [selectedClientId, clientsQuery.data, navigate])
  const clientName = clientsQuery.data?.find((c) => c.id === selectedClientId)?.clientName

  const crumbs: Crumb[] = [
    // "All Clients" rather than "Clients": the root crumb names the whole list,
    // which is what going back to it gets you.
    { label: tr('All Clients'), onClick: () => navigate('/clients') },
    // The entity's kind while its name is still loading, so the trail never
    // collapses and then jumps a level wider.
    ...(selectedClientId ? [{ label: clientName ?? tr('Client') }] : []),
  ]
  const breadcrumb = <PanelBreadcrumb crumbs={crumbs} variant="back" />

  const panel = selectedClientId ? (
    <EngagementsPanel clientId={selectedClientId} breadcrumb={breadcrumb} />
  ) : (
    <ClientsPanel onSelectClient={(id) => navigate(`/clients/${id}`)} />
  )

  // -m-6 cancels the shell's padding so the pane runs to the page edges; the
  // panel re-adds that inset around its own content.
  return isMobile ? <div className="flex h-[calc(100svh-96px)] flex-col">{panel}</div> : <div className="-m-6 h-svh">{panel}</div>
}
