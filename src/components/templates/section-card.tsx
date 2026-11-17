import { useRef } from 'react'
import { ArrowDown, ArrowUp, Settings2, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { FIELD_INPUT, NO_AUTOFILL, SelectField } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { InsertPlaceholder } from '@/components/templates/insert-placeholder'
import { EDIT_MODES, EDIT_MODE_HINTS, EDIT_MODE_LABELS, type EditMode } from '@/lib/constants'
import type { TemplateSection } from '@/lib/api/templates'
import type { FieldView } from '@/lib/template-fields'

const MODE_OPTIONS = EDIT_MODES.map((m) => ({ value: m, label: EDIT_MODE_LABELS[m] }))

/**
 * One section of a template body: its title and edit mode, then its Markdown
 * with {placeholders}. A Word template's text is its file's, so only the
 * settings change here.
 */
export function SectionCard({
  section,
  index,
  count,
  fields,
  readOnly,
  textLocked = false,
  onChange,
  onMove,
  onSettings,
  onDelete,
}: {
  section: TemplateSection
  index: number
  count: number
  fields: readonly FieldView[]
  readOnly: boolean
  /** The text, order and sections come from a Word file. */
  textLocked?: boolean
  onChange: (patch: Partial<TemplateSection>) => void
  onMove: (direction: -1 | 1) => void
  onSettings: () => void
  onDelete: () => void
}) {
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  // At the cursor, or the end when the body has not been clicked into.
  function insertAtCursor(key: string) {
    const el = bodyRef.current
    const token = `{${key}}`
    const at = el ? el.selectionStart : section.body.length
    const end = el ? el.selectionEnd : section.body.length
    onChange({ body: section.body.slice(0, at) + token + section.body.slice(end) })
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      el.setSelectionRange(at + token.length, at + token.length)
    })
  }

  const conditions = [
    section.edit_mode === 'removable' && (section.default_included ? 'Included by default' : 'Left out by default'),
    section.include_if && `Only when ${fields.find((f) => f.key === section.include_if!.field)?.label ?? `{${section.include_if.field}}`} is "${section.include_if.equals}"`,
  ].filter(Boolean)

  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">Section {index + 1}</span>
        <span className="text-helper text-muted-foreground">{`{${section.key}}`}</span>
        {!readOnly && (
          <span className="ml-auto flex items-center gap-2">
            {!textLocked && (
              <>
                <CardHeaderButton icon={ArrowUp} label="Move up" onClick={() => onMove(-1)} disabled={index === 0} />
                <CardHeaderButton icon={ArrowDown} label="Move down" onClick={() => onMove(1)} disabled={index === count - 1} />
              </>
            )}
            <CardHeaderButton icon={Settings2} label={`Settings for ${section.title}`} onClick={onSettings} />
            {!textLocked && <CardHeaderButton icon={Trash2} label={`Delete ${section.title}`} onClick={onDelete} danger disabled={count === 1} />}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 [&_button[role=combobox]]:h-row! [&_input]:h-row!">
        <FilterField label="Title" required>
          <Input
            value={section.title}
            readOnly={readOnly || textLocked}
            autoComplete={NO_AUTOFILL}
            maxLength={200}
            className={FIELD_INPUT}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </FilterField>
        <SelectField
          label="Edit Mode"
          value={section.edit_mode}
          disabled={readOnly}
          options={MODE_OPTIONS}
          onChange={(v) => onChange({ edit_mode: v as EditMode })}
        />
      </div>
      <p className="text-helper text-muted-foreground">
        {EDIT_MODE_HINTS[section.edit_mode]}
        {conditions.length > 0 && ` ${conditions.join('. ')}.`}
      </p>

      <FilterField label="Body">
        <Textarea
          ref={bodyRef}
          value={section.body}
          readOnly={readOnly || textLocked}
          rows={8}
          maxLength={20000}
          spellCheck
          placeholder="Markdown. Put a field in braces, such as {client_name}."
          className={cn(FIELD_INPUT, 'scrollbar-slim min-h-[180px]')}
          onChange={(e) => onChange({ body: e.target.value })}
        />
      </FilterField>
      {textLocked && <p className="text-helper text-muted-foreground">From the Word file. Change the text in Word, then replace the file from Details.</p>}
      {!readOnly && !textLocked && (
        <div className="flex justify-end">
          <InsertPlaceholder fields={fields} onInsert={insertAtCursor} />
        </div>
      )}
    </section>
  )
}
