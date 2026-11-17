import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { useIsMobile } from '@/hooks/use-mobile'
import { EngagementsPanel } from '@/components/clients/engagements-panel'
import { tr } from '@/lib/terms'

// Every engagement across every client. The panel is the Clients page's own,
// so the two views can't drift apart.
export default function EngagementsRoute() {
  const isMobile = useIsMobile()
  const breadcrumb = <PanelBreadcrumb crumbs={[{ label: tr('All Engagements') }]} variant="back" />
  const panel = <EngagementsPanel clientId={null} allClients breadcrumb={breadcrumb} />

  // -m-6 h-svh: the Clients page's full-bleed frame.
  return isMobile ? <div className="flex h-[calc(100svh-96px)] flex-col">{panel}</div> : <div className="-m-6 h-svh">{panel}</div>
}
