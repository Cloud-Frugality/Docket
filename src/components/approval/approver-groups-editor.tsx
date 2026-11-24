import { useState } from 'react'
import { Check, CirclePlus, TextCursorInput, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { FIELD_INPUT, NO_AUTOFILL } from '@/components/shared/dialog-form'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { RoleChips } from '@/components/access-roles/role-chips'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { usePeople } from '@/hooks/use-people'
import { usePermissions } from '@/hooks/use-permissions'
import { useApproverGroups, useDeleteApproverGroup, useSaveApproverGroup } from '@/hooks/use-teams'
import type { ApproverGroup } from '@/lib/api/teams'
import { PANEL_BUTTON_PRIMARY, SWITCHED_OFF } from '@/lib/ui-classes'

const MAX_NAME = 100
const TILE = 'rounded-card border border-border px-4'
const ROW = 'flex items-center gap-3'
// The add row and a tile being edited are raised, as in the Settings lists.
const RAISED = 'bg-surface-raised'
const CLEAR = 'opacity-80!'
const PILL = 'h-row bg-pill py-0 transition-colors hover:border-input-hover'

interface Draft {
  id: string
  name: string
  requiresAll: boolean
  memberIds: string[]
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x))

/**
 * The approver groups of the organisation (no team) or of one team, a tile
 * each, changed in place: a named set of people a rule can send a document
 * category to. Each save stands on its own.
 */
export function ApproverGroupsEditor({ teamId, open }: { teamId: string | null; open: boolean }) {
  const query = useApproverGroups(teamId, open)
  const save = useSaveApproverGroup()
  const remove = useDeleteApproverGroup()
  const { can } = usePermissions()
  const canEdit = (teamId ? query.data?.canEditTeam : query.data?.canEditOrganisation) ?? false
  const people = usePeople(open && canEdit && can('Users', 'read'))
  // A team's drawer shows only its own; the organisation's are kept in Settings.
  const groups = (query.data?.groups ?? []).filter((g) => g.teamId === teamId)

  // Null until the add row is opened.
  const [adding, setAdding] = useState<string | null>(null)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [toDelete, setToDelete] = useState<ApproverGroup | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  // The hooks report a failure themselves, so this only tracks the spinner.
  async function run(key: string, action: () => Promise<unknown>, done: () => void) {
    setBusy(key)
    try {
      await action()
      done()
    } catch {
      // Already shown.
    } finally {
      setBusy(null)
    }
  }

  // A new group opens straight into its members.
  function add() {
    const name = adding?.trim()
    if (!name) return
    void run('add', async () => {
      const created = await save.mutateAsync({ teamId, name, requiresAll: false, memberIds: [] })
      setAdding(null)
      if (created.id) setEditing({ id: created.id, name, requiresAll: false, memberIds: [] })
    }, () => {})
  }

  function saveEdit() {
    if (!editing || !editing.name.trim()) return
    const { id, name, requiresAll, memberIds } = editing
    void run(id, () => save.mutateAsync({ groupId: id, teamId, name: name.trim(), requiresAll, memberIds }), () => setEditing(null))
  }

  const onEnter = (action: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      action()
    }
  }

  if (query.isLoading) return <PanelSpinner />
  if (!query.data) return <EmptyState title="Could not load the approver groups." hint="Check your connection and try again." />

  return (
    <div className="flex flex-col gap-3 [&_button[data-size=default]]:h-row! [&_input]:h-row!">
      {canEdit &&
        (adding !== null ? (
          <div className={cn(TILE, ROW, RAISED, 'py-2.5')}>
            <Input
              autoFocus
              value={adding}
              placeholder="Example: Legal"
              aria-label="Group Name"
              autoComplete={NO_AUTOFILL}
              spellCheck={false}
              maxLength={MAX_NAME}
              className={cn(FIELD_INPUT, 'min-w-0 flex-1')}
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={onEnter(add)}
            />
            <Button type="button" size="sm" className={cn(PANEL_BUTTON_PRIMARY, 'shrink-0')} disabled={!adding.trim() || busy === 'add'} onClick={add}>
              {busy === 'add' ? <Spinner /> : <CirclePlus size={14} />}
              Add
            </Button>
            <CardHeaderButton icon={X} label="Cancel" className={CLEAR} onClick={() => setAdding(null)} />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding('')}
            className={cn(TILE, ROW, RAISED, 'cursor-pointer py-3.5 text-left transition-colors hover:border-input-hover')}
          >
            <CirclePlus size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-body text-foreground">Add Approver Group</span>
              <span className="text-helper text-muted-foreground">Name it, then pick who is in it.</span>
            </span>
          </button>
        ))}

      {groups.length === 0 && !canEdit && <p className="text-helper text-muted-foreground">No approver groups yet.</p>}

      {groups.map((group) => {
        const mine = editing?.id === group.id ? editing : null
        if (mine) {
          // Anyone active, and whoever is already in it, by name.
          const options = [
            ...(people.data ?? []).filter((p) => p.status === 'active').map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() })),
            ...group.members.filter((m) => !(people.data ?? []).some((p) => p.id === m.personId)).map((m) => ({ value: m.personId, label: m.name })),
          ].sort((a, b) => a.label.localeCompare(b.label))
          const unchanged =
            mine.name.trim() === group.name && mine.requiresAll === group.requiresAll && sameSet(mine.memberIds, group.members.map((m) => m.personId))
          const pick = (memberIds: string[]) => setEditing({ ...mine, memberIds })
          return (
            <div key={group.id} className={cn(TILE, RAISED, 'flex flex-col gap-3 p-3.5')}>
              <div className={ROW}>
                <Input
                  value={mine.name}
                  aria-label="Group Name"
                  autoComplete={NO_AUTOFILL}
                  spellCheck={false}
                  maxLength={MAX_NAME}
                  className={cn(FIELD_INPUT, 'min-w-0 flex-1')}
                  onChange={(e) => setEditing({ ...mine, name: e.target.value })}
                  onKeyDown={onEnter(saveEdit)}
                />
                <CardHeaderButton icon={Check} label="Save" className={CLEAR} onClick={saveEdit} disabled={busy === group.id || !mine.name.trim() || unchanged} />
                <CardHeaderButton icon={X} label="Cancel" className={CLEAR} onClick={() => setEditing(null)} />
                <CardHeaderButton icon={Trash2} label={`Delete ${group.name}`} className={CLEAR} danger onClick={() => setToDelete(group)} />
              </div>
              <FilterMultiSelect
                label="Members"
                values={mine.memberIds}
                onChange={pick}
                options={options}
                allLabel={can('Users', 'read') ? 'Select Members' : 'You cannot read Users'}
                disabled={!can('Users', 'read')}
                keepPlaceholder
              />
              {mine.memberIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <RoleChips values={mine.memberIds} options={options} onChange={pick} chipClassName={PILL} />
                </div>
              )}
              <label className={cn('flex cursor-pointer items-start justify-between gap-4 transition-opacity', !mine.requiresAll && SWITCHED_OFF)}>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-body text-foreground">Everyone Must Approve</span>
                  <span className="text-helper text-muted-foreground">
                    Off: any one member decides. On: every member approves, or one of them approves for the group and says why.
                  </span>
                </span>
                <Switch checked={mine.requiresAll} onCheckedChange={(requiresAll) => setEditing({ ...mine, requiresAll })} className="mt-0.5 shrink-0" />
              </label>
            </div>
          )
        }
        const names = group.members.map((m) => m.name).join(', ')
        const detail = `${group.requiresAll ? 'Everyone must approve' : 'Any one approves'}. ${names || 'No members yet'}`
        return (
          <div key={group.id} className={cn(TILE, ROW, 'py-3 transition-colors hover:border-input-hover hover:bg-row-hover')}>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-body text-foreground" title={group.name}>
                {group.name}
              </span>
              <span className="truncate text-helper text-muted-foreground" title={detail}>
                {detail}
              </span>
            </span>
            {canEdit && (
              <CardHeaderButton
                icon={TextCursorInput}
                className="size-5"
                iconClassName="size-5"
                label={`Edit ${group.name}`}
                onClick={() =>
                  setEditing({ id: group.id, name: group.name, requiresAll: group.requiresAll, memberIds: group.members.map((m) => m.personId) })
                }
              />
            )}
          </div>
        )
      })}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(next) => !next && setToDelete(null)}
        title="Delete Approver Group"
        message={
          toDelete
            ? toDelete.ruleCount > 0
              ? `Delete "${toDelete.name}"? ${toDelete.ruleCount === 1 ? 'The rule that sends files to it goes' : `The ${toDelete.ruleCount} rules that send files to it go`} with it, and those files fall back to the default approvers.`
              : `Delete "${toDelete.name}"? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        pending={!!toDelete && busy === toDelete.id}
        onConfirm={() => {
          if (!toDelete) return
          const group = toDelete
          void run(group.id, () => remove.mutateAsync(group.id), () => setEditing(null)).then(() => setToDelete(null))
        }}
      />
    </div>
  )
}
