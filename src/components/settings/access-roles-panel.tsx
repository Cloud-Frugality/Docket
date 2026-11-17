import { useEffect, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { CirclePause, CirclePlay, CirclePlus, TextCursorInput, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FIELD_INPUT, FIELD_INVALID_INPUT, FormSection, NO_AUTOFILL, SelectField } from '@/components/shared/dialog-form'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FilterField } from '@/components/shared/filter-drawer'
import { PermissionMatrix, emptyLevels, levelsOf, type Levels } from '@/components/access-roles/permission-matrix'
import { PanelHeading } from '@/components/settings/panel-heading'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import type { PanelProps } from '@/components/settings/panel'
import { usePermissions } from '@/hooks/use-permissions'
import {
  useAccessRoles,
  useCreateAccessRole,
  useDeleteAccessRole,
  useSetAccessRoleDisabled,
  useUpdateAccessRole,
} from '@/hooks/use-access-roles'
import { ACCESS_ENTITIES, LANDING_PAGES, type AccessAction } from '@/lib/constants'
import { entityOn } from '@/lib/org-modules'
import { useOrgModules } from '@/hooks/use-org-locale'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import type { AccessPermission, AccessRole } from '@/lib/api/access-roles'
import { tr } from '@/lib/terms'

const ACCESS_ENTITY = 'Users & Access Roles'

/**
 * The permission sets, and what each one can read, write and delete. Pick a
 * role from the name dropdown and the matrix under it changes.
 *
 * Read-only until Edit is pressed, because people mostly come here to look,
 * and live ticks invite a misclick. New Role shows the same fields blank.
 * Saved from the drawer's footer.
 */
export function AccessRolesPanel({ open, onStateChange, actionsRef }: PanelProps) {
  const { can } = usePermissions()
  const roles = useAccessRoles(open)
  const updateRole = useUpdateAccessRole()
  const createRole = useCreateAccessRole()
  const deleteRole = useDeleteAccessRole()
  const setDisabled = useSetAccessRoleDisabled()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<AccessRole | null>(null)

  const [name, setName] = useState('')
  const [landingPath, setLandingPath] = useState<string | null>(null)
  const [levels, setLevels] = useState<Levels>(() => emptyLevels())
  const [attempted, setAttempted] = useState(false)

  const canWrite = can(ACCESS_ENTITY, 'write')
  const canDelete = can(ACCESS_ENTITY, 'delete')

  const list = roles.data ?? []
  // Falls back to the first role so the panel always shows something, and
  // recovers if the selected role is deleted underneath it.
  const selected = list.find((r) => r.id === selectedId) ?? list[0]

  // Re-seed when the selected role changes or the drawer reopens, dropping any
  // edit so one role's unsaved matrix isn't carried onto another. Keyed on the
  // id, not `selected`, which is a new object every render and would wipe an
  // edit on any refetch.
  useEffect(() => {
    setName(selected?.name ?? '')
    setLandingPath(selected?.landingPath ?? null)
    setLevels(levelsOf(selected))
    setEditing(false)
    setCreating(false)
    setAttempted(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, open])

  // A new role starts blank, in the same fields.
  function startCreating() {
    setName('')
    setLandingPath(null)
    setLevels(emptyLevels())
    setAttempted(false)
    setCreating(true)
  }

  // Only pages the role can read are offered as a landing view.
  const modules = useOrgModules()
  const availablePages = LANDING_PAGES.filter((p) => levels[p.entity]?.read > 0 && entityOn(p.entity, modules))

  // A role can't land on a page it can't read.
  useEffect(() => {
    if (landingPath && !LANDING_PAGES.some((p) => p.path === landingPath && levels[p.entity]?.read > 0)) {
      setLandingPath(null)
    }
  }, [levels, landingPath])

  function setLevel(entity: string, action: AccessAction, value: number) {
    setLevels((prev) => ({ ...prev, [entity]: { ...prev[entity], [action]: value } }))
  }

  const nameInvalid = attempted && !name.trim()
  // The built-in Administrator is assignable but not adjustable.
  const adjustable = !!selected && !selected.isSystem

  function cancelEdit() {
    setName(selected?.name ?? '')
    setLandingPath(selected?.landingPath ?? null)
    setLevels(levelsOf(selected))
    setEditing(false)
    setCreating(false)
    setAttempted(false)
  }

  async function save() {
    if (!creating && !selected) return
    setAttempted(true)
    if (!name.trim()) return
    const permissions: AccessPermission[] = ACCESS_ENTITIES.map((entity) => ({
      entity,
      readLevel: levels[entity].read,
      writeLevel: levels[entity].write,
      deleteLevel: levels[entity].delete,
    }))
    try {
      if (creating) {
        // New roles start enabled; the new one is shown once it's saved.
        const created = await createRole.mutateAsync({ name: name.trim(), enabled: true, landingPath, permissions })
        setCreating(false)
        if (created?.id) setSelectedId(created.id)
      } else if (selected) {
        await updateRole.mutateAsync({
          id: selected.id,
          // Enabled is owned by the heading's toggle, not this form.
          input: { name: name.trim(), enabled: selected.enabled, landingPath, permissions },
        })
        setEditing(false)
      }
      setAttempted(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : `Unable to ${creating ? 'create' : 'update'} the role.`)
    }
  }

  // While editing, the footer holds Cancel and Save.
  const changing = editing || creating
  const saving = updateRole.isPending || createRole.isPending
  useEffect(() => onStateChange(changing, saving), [changing, saving, onStateChange])
  useEffect(() => {
    actionsRef.current = { save: () => void save(), cancel: cancelEdit }
  })

  function confirmDelete() {
    if (!toDelete) return
    const id = toDelete.id
    deleteRole.mutate(id, {
      onSuccess: () => {
        setToDelete(null)
        // Fall back to the first remaining role.
        if (selectedId === id) setSelectedId(null)
      },
      onError: (error) => notifyError(error instanceof Error ? error.message : 'Unable to delete the role.'),
    })
  }

  return (
    <>
      <PanelHeading
        title="Access Roles"
        hint="What each role may do."
        action={
          !changing ? (
            <div className="flex items-center gap-2">
              {canWrite && adjustable && selected && (
                <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setEditing(true)}>
                  <TextCursorInput size={16} />
                  Edit
                </Button>
              )}
              {canWrite && adjustable && selected && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={PANEL_BUTTON}
                  disabled={setDisabled.isPending}
                  onClick={() => setDisabled.mutate({ id: selected.id, disabled: selected.enabled })}
                >
                  {/* Names what pressing does, not the role's state. */}
                  {selected.enabled ? <CirclePause size={14} /> : <CirclePlay size={14} />}
                  {selected.enabled ? 'Disable' : 'Enable'}
                </Button>
              )}
              {canDelete && adjustable && selected && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(PANEL_BUTTON, 'border-error text-error hover:bg-error/15 hover:text-error')}
                  onClick={() => setToDelete(selected)}
                >
                  <Trash2 size={14} />
                  Delete
                </Button>
              )}
              {canWrite && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(PANEL_BUTTON, 'border-primary text-primary hover:bg-primary/15 hover:text-primary')}
                  onClick={startCreating}
                >
                  <CirclePlus size={14} />
                  New Role
                </Button>
              )}
            </div>
          ) : undefined
        }
      />
      {roles.isLoading ? (
        <PanelSpinner />
      ) : roles.isError && roles.data === undefined ? (
        <EmptyState title="Could not load the roles." hint="Check your connection and try again." />
      ) : list.length === 0 && !creating ? (
        <EmptyState title="No access roles yet." hint="Create a role to define what its members can do." />
      ) : (
        <div className="grid grid-cols-2 content-start gap-4 [&_button[role=combobox]]:h-row!">
          <FormSection label="Role Details" />

          {/* The name carries both jobs: a picker while viewing, a rename box
              while editing. */}
          {changing ? (
            <FilterField label="Role Name" required>
              <Input
                value={name}
                placeholder="Example: Delivery Manager"
                autoComplete={NO_AUTOFILL}
                spellCheck={false}
                maxLength={200}
                aria-invalid={nameInvalid || undefined}
                className={cn(FIELD_INPUT, 'h-row!', nameInvalid && FIELD_INVALID_INPUT)}
                onChange={(e) => setName(e.target.value)}
              />
            </FilterField>
          ) : (
            <SelectField
              label="Role Selector"
              value={selected?.id ?? ''}
              // The label says what the tags used to: built-in, or switched off.
              options={list.map((r) => ({ value: r.id, label: `${r.name}${r.isSystem ? ' - Built-In' : !r.enabled ? ' - Disabled' : ''}` }))}
              onChange={setSelectedId}
            />
          )}

          {/* Reading, the rest is dimmed and can't be touched. */}
          <div inert={!changing || undefined} className={cn(!changing && 'opacity-50')}>
            <SelectField
              label="Default Landing View"
              value={landingPath ?? 'default'}
              options={[{ value: 'default', label: 'Default' }, ...availablePages.map((p) => ({ value: p.path, label: tr(p.label) }))]}
              onChange={(v) => setLandingPath(v === 'default' ? null : v)}
            />
          </div>

          <div inert={!changing || undefined} className={cn('col-span-2 grid grid-cols-2 gap-4', !changing && 'opacity-50')}>
            <FormSection label="Permissions" />
            <div className="col-span-2">
              <PermissionMatrix levels={levels} onChange={setLevel} readOnly={!changing} />
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(next) => !next && setToDelete(null)}
        title="Delete Role"
        message={toDelete ? `Delete the role "${toDelete.name}"? Members lose the access it grants. This cannot be undone.` : ''}
        confirmLabel="Delete"
        pending={deleteRole.isPending}
        onConfirm={confirmDelete}
      />
    </>
  )
}
