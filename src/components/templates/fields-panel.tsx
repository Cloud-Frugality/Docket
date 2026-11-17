import { ArrowDown, ArrowUp, CircleAlert, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/shared/empty-state'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { CHIP, CHIP_TONE } from '@/lib/ui-classes'
import { TEMPLATE_FIELD_TYPE_LABELS } from '@/lib/constants'
import type { FieldView } from '@/lib/template-fields'

/**
 * The template's fields, one per placeholder in the body, in the order the
 * input form asks for them. A field whose placeholder has left the body is
 * highlighted, since the template can't publish until it is restored or
 * deleted.
 */
export function FieldsPanel({
  fields,
  builtins,
  readOnly,
  onOpen,
  onDelete,
  onMove,
}: {
  fields: readonly FieldView[]
  /** Built-in placeholders the body uses; the app fills these, so they have no field. */
  builtins: readonly string[]
  readOnly: boolean
  onOpen: (field: FieldView) => void
  onDelete: (key: string) => void
  /** Moves a live field one place up (-1) or down (1). */
  onMove: (key: string, direction: -1 | 1) => void
}) {
  const orphans = fields.filter((f) => f.is_orphaned).length
  const live = fields.filter((f) => !f.is_orphaned)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">Fields</span>
        <span className="text-helper text-muted-foreground">
          {fields.length === 1 ? '1 field' : `${fields.length} fields`}
          {orphans > 0 && `, ${orphans} not in the body`}
        </span>
      </div>
      {builtins.length > 0 && (
        <p className="text-helper text-muted-foreground">
          Filled automatically: {builtins.map((k) => `{${k}}`).join(', ')}
        </p>
      )}
      {fields.length === 0 ? (
        <EmptyState title="No fields yet." hint="Put a placeholder such as {client_name} in a section, or use Insert Placeholder." />
      ) : (
        fields.map((f) => (
          <div
            key={f.key}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(f)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(f))}
            className={cn(
              'flex cursor-pointer flex-col gap-1 rounded-card border bg-card px-3 py-2 transition-colors hover:bg-row-hover',
              f.is_orphaned ? 'border-warning' : 'border-border',
            )}
          >
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-label text-foreground">
                {f.label}
                {f.required && <span className="text-warning"> *</span>}
              </span>
              {f.isNew && <span className={cn(CHIP, CHIP_TONE.info)}>New</span>}
              {!f.is_orphaned && !readOnly && (
                <>
                  <CardHeaderButton icon={ArrowUp} label={`Move ${f.label} up`} onClick={() => onMove(f.key, -1)} disabled={live[0]?.key === f.key} />
                  <CardHeaderButton icon={ArrowDown} label={`Move ${f.label} down`} onClick={() => onMove(f.key, 1)} disabled={live[live.length - 1]?.key === f.key} />
                </>
              )}
              {f.is_orphaned && !readOnly && (
                <CardHeaderButton icon={Trash2} label={`Delete ${f.label}`} onClick={() => onDelete(f.key)} danger />
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-helper text-muted-foreground">
              <span className="truncate">{`{${f.key}}`}</span>
              <span className="shrink-0">{TEMPLATE_FIELD_TYPE_LABELS[f.type]}</span>
            </div>
            {f.is_orphaned && (
              <span className="flex items-center gap-1.5 text-helper text-warning">
                <CircleAlert size={12} strokeWidth={1.5} className="shrink-0" />
                Not in the body. Restore the placeholder or delete the field.
              </span>
            )}
          </div>
        ))
      )}
    </div>
  )
}
