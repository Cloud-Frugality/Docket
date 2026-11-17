import { useState } from 'react'
import { CirclePlus, TextCursorInput } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { SelectField } from '@/components/shared/dialog-form'
import { EmptyState } from '@/components/shared/empty-state'
import { EntityDrawer, EntityFields, entityFormOf } from '@/components/legal-entities/entity-drawer'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import type { LegalEntity, LegalEntityInput } from '@/types/entities'

/**
 * One side's legal entities, the way Settings shows ours: pick one from the
 * list and read its details below. Edit and Add Entity open the entity's own
 * drawer, since the form this sits in has its own Save. Used on a client's
 * drawer, for its group's companies.
 */
export function EntityList({
  entities,
  loading,
  failed,
  owner,
  readOnly,
  onSave,
  saving,
}: {
  entities: readonly LegalEntity[]
  loading: boolean
  failed: boolean
  owner: string
  readOnly: boolean
  onSave: (input: LegalEntityInput) => Promise<unknown>
  saving: boolean
}) {
  const locale = useOrgLocale()
  const [pickedId, setPickedId] = useState('')
  const [open, setOpen] = useState<'edit' | 'new' | null>(null)
  // Until one is picked, the default shows (the list comes default first).
  const entity = entities.find((e) => e.id === pickedId) ?? entities[0]

  return (
    <div className="col-span-2 grid grid-cols-2 gap-4">
      {loading ? (
        <div className="col-span-2 flex justify-center py-10">
          <Spinner />
        </div>
      ) : failed ? (
        <div className="col-span-2">
          <EmptyState title="Could not load the legal entities." hint="Check your connection and try again." />
        </div>
      ) : (
        <>
          <div className="col-span-2 flex items-end gap-2">
            {entity && (
              <div className="min-w-0 flex-1">
                <SelectField
                  label="Legal Entity"
                  value={entity.id}
                  options={entities.map((e) => ({
                    value: e.id,
                    label: `${e.registeredName}${e.isDefault ? ' - Default' : !e.isActive ? ' - Switched Off' : ''}`,
                    flagCode: e.countryCode || undefined,
                  }))}
                  onChange={setPickedId}
                />
              </div>
            )}
            {!readOnly && (
              <span className="ml-auto flex shrink-0 gap-2">
                {entity && (
                  <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setOpen('edit')}>
                    <TextCursorInput size={16} />
                    Edit
                  </Button>
                )}
                <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setOpen('new')}>
                  <CirclePlus size={14} />
                  Add Entity
                </Button>
              </span>
            )}
          </div>
          {entity ? (
            // Read here, dimmed; changed in the entity's drawer.
            <div inert className="col-span-2 grid grid-cols-2 content-start gap-4 opacity-50">
              <EntityFields form={entityFormOf(entity, locale)} onChange={() => {}} entity={entity} attempted={false} page="details" />
              <EntityFields form={entityFormOf(entity, locale)} onChange={() => {}} entity={entity} attempted={false} page="address" />
            </div>
          ) : (
            <div className="col-span-2">
              <EmptyState title="No legal entities yet." hint={readOnly ? undefined : 'Add the first one, and it becomes the default.'} />
            </div>
          )}
        </>
      )}
      <EntityDrawer
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
        entity={open === 'edit' ? entity : undefined}
        owner={owner}
        onSave={async (input) => {
          const saved = (await onSave(input)) as { id?: string } | undefined
          // Stay on the one just saved, a new one included.
          if (saved?.id) setPickedId(saved.id)
        }}
        saving={saving}
      />
    </div>
  )
}
