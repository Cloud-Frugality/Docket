import { useState } from 'react'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { BUTTON_SAVE, FormSection, useResetOnOpen } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
import { ToggleRow } from '@/components/shared/toggle-row'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { RoleChips } from '@/components/access-roles/role-chips'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useDocumentAccess, useSetDocumentAccess } from '@/hooks/use-documents'
import { usePeople } from '@/hooks/use-people'
import { usePermissions } from '@/hooks/use-permissions'
import { useTeamsOverview } from '@/hooks/use-teams'
import type { AccessTarget } from '@/lib/api/documents'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY, TAG } from '@/lib/ui-classes'

const PILL = 'h-row bg-pill py-0 transition-colors hover:border-input-hover'
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x))

/**
 * Who may see one folder or file. Not restricted, everyone who can see its
 * client or engagement sees it. Restricted, only the people and teams named
 * here do, with global admins. It saves on its own, apart from the form
 * around it.
 */
export function AccessPanel({ target, open, kind }: { target: AccessTarget; open: boolean; kind: 'folder' | 'file' }) {
  const query = useDocumentAccess(target, open)
  const save = useSetDocumentAccess()
  const { can } = usePermissions()
  const canEdit = query.data?.canEdit ?? false
  const mayReadUsers = can('Users', 'read')
  const people = usePeople(open && canEdit && mayReadUsers)
  const teams = useTeamsOverview(open && canEdit)

  const [restricted, setRestricted] = useState(false)
  const [personIds, setPersonIds] = useState<string[]>([])
  const [teamIds, setTeamIds] = useState<string[]>([])
  const [sharedPersonIds, setSharedPersonIds] = useState<string[]>([])
  const [sharedTeamIds, setSharedTeamIds] = useState<string[]>([])
  function reset() {
    setRestricted(query.data?.restricted ?? false)
    setPersonIds(query.data?.people.map((p) => p.id) ?? [])
    setTeamIds(query.data?.teams.map((t) => t.id) ?? [])
    setSharedPersonIds(query.data?.sharedPeople.map((p) => p.id) ?? [])
    setSharedTeamIds(query.data?.sharedTeams.map((t) => t.id) ?? [])
  }
  // Filled once what is saved has loaded, and again when it changes under us.
  useResetOnOpen(open, reset, !!query.data)
  const [seen, setSeen] = useState(query.data)
  if (query.data !== seen) {
    setSeen(query.data)
    reset()
  }

  if (query.isLoading) return <PanelSpinner />
  if (!query.data) return <EmptyState title="Could not load who can see this." hint="Check your connection and try again." />
  const saved = query.data

  // Anyone active and every team on offer, plus whoever is already named, by name.
  const alreadyPeople = [...saved.people, ...saved.sharedPeople]
  const alreadyTeams = [...saved.teams, ...saved.sharedTeams]
  const personOptions = [
    ...(people.data ?? []).filter((p) => p.status === 'active').map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() })),
    ...alreadyPeople
      .filter((p, i) => alreadyPeople.findIndex((o) => o.id === p.id) === i && !(people.data ?? []).some((o) => o.id === p.id))
      .map((p) => ({ value: p.id, label: p.name })),
  ].sort((a, b) => a.label.localeCompare(b.label))
  const teamOptions = [
    ...(teams.data?.teams ?? []).filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name })),
    ...alreadyTeams
      .filter((t, i) => alreadyTeams.findIndex((o) => o.id === t.id) === i && !(teams.data?.teams ?? []).some((o) => o.id === t.id))
      .map((t) => ({ value: t.id, label: t.name })),
  ].sort((a, b) => a.label.localeCompare(b.label))
  // The restriction and the sharing are two lists; only the one changed is sent.
  const restrictionDirty =
    restricted !== saved.restricted ||
    (restricted && (!sameSet(personIds, saved.people.map((p) => p.id)) || !sameSet(teamIds, saved.teams.map((t) => t.id))))
  const sharingDirty =
    !sameSet(sharedPersonIds, saved.sharedPeople.map((p) => p.id)) || !sameSet(sharedTeamIds, saved.sharedTeams.map((t) => t.id))
  const dirty = restrictionDirty || sharingDirty

  if (!canEdit) {
    const sharedWith = [...saved.sharedPeople, ...saved.sharedTeams]
    return (
      <div className="flex flex-col gap-3">
        <p className="text-body text-foreground">
          {saved.restricted
            ? `Restricted. Only the people and teams below, and global admins, can see this ${kind}.`
            : `Not restricted. Everyone who can see its record can see this ${kind}.`}
        </p>
        {saved.restricted && (
          <div className="flex flex-wrap items-center gap-1.5">
            {[...saved.people, ...saved.teams].map((who) => (
              <span key={who.id} className={TAG}>
                {who.name}
              </span>
            ))}
          </div>
        )}
        {sharedWith.length > 0 && (
          <>
            <FormSection label="Shared With" />
            <div className="flex flex-wrap items-center gap-1.5">
              {sharedWith.map((who) => (
                <span key={who.id} className={TAG}>
                  {who.name}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 [&_button[data-size=default]]:h-row!">
      <ToggleRow
        leadingIcon={Lock}
        label="Restricted"
        description={
          kind === 'folder'
            ? 'On, only the people and teams you name can see this folder and everything in it. Everyone else sees no sign of it.'
            : 'On, only the people and teams you name can see this file. Everyone else sees no sign of it.'
        }
        checked={restricted}
        onCheckedChange={setRestricted}
      />
      {restricted && (
        <>
          <FilterMultiSelect
            label="People"
            values={personIds}
            onChange={setPersonIds}
            options={personOptions}
            allLabel={mayReadUsers ? 'Select People' : 'You cannot read Users'}
            disabled={!mayReadUsers}
            keepPlaceholder
          />
          <RoleChips values={personIds} options={personOptions} onChange={setPersonIds} chipClassName={PILL} />
          <FilterMultiSelect label="Teams" values={teamIds} onChange={setTeamIds} options={teamOptions} allLabel="Select Teams" keepPlaceholder />
          <RoleChips values={teamIds} options={teamOptions} onChange={setTeamIds} chipClassName={PILL} />
          <p className="text-helper text-muted-foreground">
            You stay on the list yourself, and global admins always have access. An approver who is not named here will not see it to approve it.
          </p>
        </>
      )}
      <FormSection label="Shared With" />
      <p className="text-helper text-muted-foreground">
        {kind === 'folder'
          ? 'For people who only see the files they uploaded. Those you name here can also open and download everything in this folder, and nothing else.'
          : 'For people who only see the files they uploaded. Those you name here can also open and download this file, and nothing else.'}
        {restricted ? ` Sharing does not get past the restriction: name them above too.` : ''}
      </p>
      <FilterMultiSelect
        label="People"
        values={sharedPersonIds}
        onChange={setSharedPersonIds}
        options={personOptions}
        allLabel={mayReadUsers ? 'Select People' : 'You cannot read Users'}
        disabled={!mayReadUsers}
        keepPlaceholder
      />
      <RoleChips values={sharedPersonIds} options={personOptions} onChange={setSharedPersonIds} chipClassName={PILL} />
      <FilterMultiSelect label="Teams" values={sharedTeamIds} onChange={setSharedTeamIds} options={teamOptions} allLabel="Select Teams" keepPlaceholder />
      <RoleChips values={sharedTeamIds} options={teamOptions} onChange={setSharedTeamIds} chipClassName={PILL} />
      {dirty && (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={reset}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            className={PANEL_BUTTON_PRIMARY}
            disabled={save.isPending}
            // The hook reports a failure itself.
            onClick={() =>
              save.mutate({
                ...target,
                ...(restrictionDirty ? { restricted, personIds: restricted ? personIds : [], teamIds: restricted ? teamIds : [] } : {}),
                ...(sharingDirty ? { shared: { personIds: sharedPersonIds, teamIds: sharedTeamIds } } : {}),
              })
            }
          >
            {save.isPending ? <Spinner /> : null}
            Save Access
          </Button>
        </div>
      )}
    </div>
  )
}

/** A folder's access, from the ribbon. */
export function FolderAccessDrawer({
  open,
  onOpenChange,
  folder,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: { id: string; name: string } | null
}) {
  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Folder Access"
      subtitle={folder ? `Who can see ${folder.name} and what is in it.` : undefined}
      width={520}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" className={BUTTON_SAVE} onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </SheetFooter>
      }
    >
      <div className="scrollbar-slim flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-5">
        {folder && <AccessPanel target={{ folderId: folder.id }} open={open} kind="folder" />}
      </div>
    </AppSheet>
  )
}
