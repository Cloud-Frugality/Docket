import { ApproverGroupsEditor } from '@/components/approval/approver-groups-editor'
import { PanelHeading } from '@/components/settings/panel-heading'

/**
 * The organisation's approver groups: sets of people any team's, client's or
 * engagement's rules can send a document category to. A team keeps its own
 * groups in its drawer.
 */
export function ApproverGroupsPanel({ open }: { open: boolean }) {
  return (
    <>
      <PanelHeading title="Approver Groups" hint="Sets of people a document category can be sent to for approval, across every team." />
      <ApproverGroupsEditor teamId={null} open={open} />
    </>
  )
}
