import { useCallback, useRef, useState } from 'react'
import { Building, CalendarClock, NotebookText, Scale, ShieldCogCorner, UserCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet } from '@/components/shared/app-sheet'
import { SectionMenu } from '@/components/shared/section-menu'
import { Spinner } from '@/components/ui/spinner'
import { BUTTON_CANCEL, BUTTON_SAVE, useResetOnOpen } from '@/components/shared/dialog-form'
import { AccessRolesPanel } from '@/components/settings/access-roles-panel'
import { ApproverGroupsPanel } from '@/components/settings/approver-groups-panel'
import { EntitiesPanel } from '@/components/settings/entities-panel'
import { ListsPanel } from '@/components/settings/lists-panel'
import { OrganisationPanel } from '@/components/settings/organisation-panel'
import { RetentionPanel } from '@/components/settings/retention-panel'
import type { PanelActions } from '@/components/settings/panel'

type Section = 'organisation' | 'entities' | 'lists' | 'retention' | 'groups' | 'roles'

/**
 * Settings: one drawer, its sections named down the left and the chosen one
 * shown beside them. Everything is changed in place. A section the caller can't use is absent,
 * not disabled.
 */
export function SettingsDrawer({
  open,
  onOpenChange,
  globalAdmin,
  canReadRoles,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Runs the organisation, its entities and its lists. */
  globalAdmin: boolean
  /** Holds Users & Access Roles read. */
  canReadRoles: boolean
}) {
  const sections = [
    ...(globalAdmin
      ? ([
          { key: 'organisation', label: 'Organisation', icon: Building },
          { key: 'entities', label: 'Legal Entities', icon: Scale },
          { key: 'lists', label: 'Lists', icon: NotebookText },
          { key: 'retention', label: 'Retention', icon: CalendarClock },
          { key: 'groups', label: 'Approver Groups', icon: UserCheck },
        ] as const)
      : []),
    ...(canReadRoles ? ([{ key: 'roles', label: 'Access Roles', icon: ShieldCogCorner }] as const) : []),
  ]
  const [picked, setPicked] = useState<Section>('roles')
  // Each opening starts on the first section the caller has.
  useResetOnOpen(open, () => setPicked(sections[0].key))
  const section = sections.some((s) => s.key === picked) ? picked : sections[0].key

  // What each saving panel reports, and how the footer reaches it.
  type PanelState = { dirty: boolean; saving: boolean }
  const [states, setStates] = useState<Partial<Record<Section, PanelState>>>({})
  const markOrganisation = useCallback((dirty: boolean, saving: boolean) => setStates((prev) => ({ ...prev, organisation: { dirty, saving } })), [])
  const markEntities = useCallback((dirty: boolean, saving: boolean) => setStates((prev) => ({ ...prev, entities: { dirty, saving } })), [])
  const organisationActions = useRef<PanelActions | null>(null)
  const markRetention = useCallback((dirty: boolean, saving: boolean) => setStates((prev) => ({ ...prev, retention: { dirty, saving } })), [])
  const retentionActions = useRef<PanelActions | null>(null)
  const markRoles = useCallback((dirty: boolean, saving: boolean) => setStates((prev) => ({ ...prev, roles: { dirty, saving } })), [])
  const rolesActions = useRef<PanelActions | null>(null)
  const entitiesActions = useRef<PanelActions | null>(null)
  // The footer works on the section on show.
  const shown = states[section]
  const actions = { organisation: organisationActions, entities: entitiesActions, roles: rolesActions, retention: retentionActions, lists: null, groups: null }[section]

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      // Unsaved work in any section, so closing asks first.
      unsavedValue={!!states.organisation?.dirty || !!states.retention?.dirty}
      title="Settings"
      subtitle="Everything that configures the app, in one place."
      width={820}
      footer={
        // Done until the section on show has changes, then Cancel and Save Changes.
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          {shown?.dirty && actions ? (
            <>
              <Button key="cancel" type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => actions.current?.cancel()}>
                Cancel
              </Button>
              <Button key="save" type="button" className={BUTTON_SAVE} disabled={shown.saving} onClick={() => actions.current?.save()}>
                {shown.saving ? <Spinner /> : 'Save Changes'}
              </Button>
            </>
          ) : (
            // Keyed apart, or Done would be reused as Cancel and fade from blue.
            <Button key="done" type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
              Done
            </Button>
          )}
        </SheetFooter>
      }
    >
      <div className="flex min-h-0 flex-1">
        <SectionMenu label="Settings sections" sections={sections} section={section} onSection={setPicked} />
        {/* Every panel stays mounted, so moving between sections keeps unsaved changes. */}
        {/* relative: a loading panel centres its spinner on this pane. */}
        <div className="scrollbar-slim relative min-w-0 flex-1 overflow-y-auto px-5 py-5">
          {globalAdmin && (
            <>
              <div hidden={section !== 'organisation'}>
                <OrganisationPanel open={open} onStateChange={markOrganisation} actionsRef={organisationActions} />
              </div>
              <div hidden={section !== 'entities'}>
                <EntitiesPanel open={open} onStateChange={markEntities} actionsRef={entitiesActions} />
              </div>
              <div hidden={section !== 'lists'}>
                <ListsPanel open={open} />
              </div>
              <div hidden={section !== 'retention'}>
                <RetentionPanel open={open} onStateChange={markRetention} actionsRef={retentionActions} />
              </div>
              <div hidden={section !== 'groups'}>
                <ApproverGroupsPanel open={open} />
              </div>
            </>
          )}
          {canReadRoles && (
            <div hidden={section !== 'roles'}>
              <AccessRolesPanel open={open} onStateChange={markRoles} actionsRef={rolesActions} />
            </div>
          )}
        </div>
      </div>
    </AppSheet>
  )
}
