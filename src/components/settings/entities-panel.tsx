import { useEffect, useState } from 'react'
import { CirclePlus, TextCursorInput, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { notifyError } from '@/lib/notify'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/shared/dialog-form'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { EntityFields, entityFormOf, entityInputOf, type EntityFormValues } from '@/components/legal-entities/entity-drawer'
import { PanelHeading } from '@/components/settings/panel-heading'
import type { PanelProps } from '@/components/settings/panel'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { useDeleteOurEntity, useOurEntities, useSaveOurEntity } from '@/hooks/use-teams'
import { PANEL_BUTTON } from '@/lib/ui-classes'

const NEW = 'new'

/**
 * Our legal entities. One is picked from the list and its details read
 * below; Edit makes them changeable in place, saved from the drawer's footer.
 * The default is what a team without its own default uses.
 */
export function EntitiesPanel({ open, onStateChange, actionsRef }: PanelProps) {
  const entities = useOurEntities(open)
  const save = useSaveOurEntity()
  const remove = useDeleteOurEntity()
  const [confirming, setConfirming] = useState(false)
  const locale = useOrgLocale()
  const list = entities.data ?? []
  // The entity on show: an id, or NEW while one is being added.
  const [pickedId, setPickedId] = useState('')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<EntityFormValues>(() => entityFormOf(undefined, locale))
  const [attempted, setAttempted] = useState(false)
  // Until one is picked, the default shows (the list comes default first).
  const entity = pickedId === NEW ? undefined : (list.find((e) => e.id === pickedId) ?? list[0])
  const adding = pickedId === NEW

  // The fields follow the entity on show, unless they're being edited.
  useEffect(() => {
    if (!editing) setForm(entityFormOf(entity, locale))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, editing])

  function stopEditing() {
    setEditing(false)
    setAttempted(false)
    if (adding) setPickedId('')
  }

  // Each opening of Settings starts reading.
  useEffect(() => {
    if (open) stopEditing()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function submit() {
    setAttempted(true)
    if (!form.registeredName.trim()) return
    try {
      const saved = (await save.mutateAsync(entityInputOf(form, entity))) as { id?: string }
      setEditing(false)
      setAttempted(false)
      // Stay on the one just saved, a new one included.
      if (saved?.id) setPickedId(saved.id)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save the entity.')
    }
  }

  // While editing, the footer holds Cancel and Save.
  useEffect(() => onStateChange(editing, save.isPending), [editing, save.isPending, onStateChange])
  useEffect(() => {
    actionsRef.current = { save: () => void submit(), cancel: stopEditing }
  })

  return (
    <div>
      <PanelHeading
        title="Legal Entities"
        hint="The companies our documents can come from."
        action={
          !editing && (
            // Equal columns, so every button is as wide as Add Entity.
            <span className="grid auto-cols-fr grid-flow-col gap-2">
              {entity && (
                <Button type="button" variant="ghost" size="sm" className={cn(PANEL_BUTTON, 'w-full')} onClick={() => setEditing(true)}>
                  <TextCursorInput size={16} />
                  Edit
                </Button>
              )}
              {/* The default can't go, so it has no Delete. */}
              {entity && !entity.isDefault && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(PANEL_BUTTON, 'w-full border-error text-error hover:bg-error/15 hover:text-error')}
                  onClick={() => setConfirming(true)}
                >
                  <Trash2 size={14} />
                  Delete
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cn(PANEL_BUTTON, 'w-full border-primary text-primary hover:bg-primary/15 hover:text-primary')}
                onClick={() => {
                  setPickedId(NEW)
                  setEditing(true)
                }}
              >
                <CirclePlus size={14} />
                Add Entity
              </Button>
            </span>
          )
        }
      />
      {entities.isLoading ? (
        <PanelSpinner />
      ) : entities.isError && entities.data === undefined ? (
        <EmptyState title="Could not load the legal entities." hint="Check your connection and try again." />
      ) : !entity && !adding ? (
        <EmptyState title="No legal entities yet." hint="Add the first one, and it becomes the default." />
      ) : (
        <div className="grid grid-cols-2 content-start gap-4 [&_button[role=combobox]]:h-row! [&_input]:h-row!">
          {!adding && (
            <div className="col-span-2">
              <SelectField
                label="Legal Entity"
                value={entity?.id ?? ''}
                // Switching would drop what's being typed.
                disabled={editing}
                options={list.map((e) => ({
                  value: e.id,
                  label: `${e.registeredName}${e.isDefault ? ' - Default' : !e.isActive ? ' - Switched Off' : ''}`,
                  flagCode: e.countryCode || undefined,
                }))}
                onChange={setPickedId}
              />
            </div>
          )}
          {/* The same fields either way; reading, they're dimmed and can't be touched. */}
          <div inert={!editing || undefined} className={cn('col-span-2 grid grid-cols-2 content-start gap-4', !editing && 'opacity-50')}>
            <EntityFields form={form} onChange={setForm} entity={entity} attempted={attempted} page="details" />
            <EntityFields form={form} onChange={setForm} entity={entity} attempted={attempted} page="address" />
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete Legal Entity"
        message={entity ? `Delete "${entity.registeredName}"? This cannot be undone.` : ''}
        confirmLabel="Delete"
        pending={remove.isPending}
        onConfirm={() => {
          if (!entity) return
          remove.mutate(entity.id, {
            // Back to the default.
            onSuccess: () => {
              setConfirming(false)
              setPickedId('')
            },
            onError: (error) => {
              setConfirming(false)
              notifyError(error instanceof Error ? error.message : 'Unable to delete the entity.')
            },
          })
        }}
      />
    </div>
  )
}
