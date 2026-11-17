import { useId, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet } from '@/components/shared/app-sheet'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  NO_AUTOFILL,
  ReadOnlyValue,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { ToggleRow } from '@/components/shared/toggle-row'
import type { TemplateSection } from '@/lib/api/templates'
import type { FieldView } from '@/lib/template-fields'

const ALWAYS = 'always'

/**
 * A section's settings beyond its title and edit mode: whether a removable
 * section starts in or out, and the condition that includes it. Changes go
 * into the editor's draft; Save Draft writes them.
 */
export function SectionSettingsDrawer({
  open,
  onOpenChange,
  section,
  fields,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  section: TemplateSection | null
  fields: readonly FieldView[]
  onApply: (patch: Partial<TemplateSection>) => void
}) {
  const [defaultIncluded, setDefaultIncluded] = useState(true)
  const [conditionField, setConditionField] = useState(ALWAYS)
  const [conditionValue, setConditionValue] = useState('')
  const [attempted, setAttempted] = useState(false)
  const formId = useId()

  useResetOnOpen(open, () => {
    setDefaultIncluded(section?.default_included ?? true)
    setConditionField(section?.include_if?.field ?? ALWAYS)
    setConditionValue(section?.include_if?.equals ?? '')
    setAttempted(false)
  })

  const fieldOptions = [
    { value: ALWAYS, label: 'Always (no condition)' },
    ...fields.filter((f) => !f.is_orphaned && f.type !== 'table').map((f) => ({ value: f.key, label: f.label })),
  ]
  const picked = fields.find((f) => f.key === conditionField)
  const valueInvalid = attempted && conditionField !== ALWAYS && !conditionValue.trim()

  function apply() {
    setAttempted(true)
    if (conditionField !== ALWAYS && !conditionValue.trim()) return
    onApply({
      default_included: defaultIncluded,
      include_if: conditionField === ALWAYS ? null : { field: conditionField, equals: conditionValue.trim() },
    })
    onOpenChange(false)
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Section Settings"
      subtitle={section ? `When "${section.title}" appears in a document.` : undefined}
      width={608}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} className={BUTTON_SAVE}>
            Apply
          </Button>
        </SheetFooter>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
        className="scrollbar-slim grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row! [&_input]:h-row!"
      >
        <FilterField label="Section Key" className="col-span-2">
          <ReadOnlyValue>{section ? `{${section.key}}` : '-'}</ReadOnlyValue>
        </FilterField>
        <ToggleRow
          className="col-span-2"
          label="Included by Default"
          description={
            section?.edit_mode === 'removable'
              ? 'Whether the section starts in the document. Its author can take it out or put it back.'
              : 'Applies once the section is Removable.'
          }
          checked={defaultIncluded}
          disabled={section?.edit_mode !== 'removable'}
          onCheckedChange={setDefaultIncluded}
        />

        <FormSection label="Include Only If" />
        <SelectField label="Field" value={conditionField} options={fieldOptions} onChange={setConditionField} />
        {picked && (picked.type === 'select' || picked.type === 'boolean') ? (
          <SelectField
            label="Equals"
            required
            placeholder="Select Value"
            value={conditionValue}
            invalid={valueInvalid}
            options={(picked.type === 'boolean' ? ['Yes', 'No'] : picked.options).map((o) => ({ value: o, label: o }))}
            onChange={setConditionValue}
          />
        ) : (
          <FilterField label="Equals" required={conditionField !== ALWAYS}>
            <Input
              value={conditionValue}
              disabled={conditionField === ALWAYS}
              autoComplete={NO_AUTOFILL}
              maxLength={200}
              placeholder="Value"
              aria-invalid={valueInvalid || undefined}
              className={cn(FIELD_INPUT, valueInvalid && FIELD_INVALID_INPUT)}
              onChange={(e) => setConditionValue(e.target.value)}
            />
          </FilterField>
        )}
      </form>
    </AppSheet>
  )
}
