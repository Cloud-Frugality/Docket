import { useId, useState } from 'react'
import { Table2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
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
import { TableColumnsDrawer } from '@/components/templates/table-columns-drawer'
import { TEMPLATE_FIELD_TYPES, TEMPLATE_FIELD_TYPE_LABELS, type TemplateFieldType } from '@/lib/constants'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import type { TableConfig, TemplateField } from '@/lib/api/templates'
import type { FieldView } from '@/lib/template-fields'

const TYPE_OPTIONS = TEMPLATE_FIELD_TYPES.map((t) => ({ value: t, label: TEMPLATE_FIELD_TYPE_LABELS[t] }))

type FieldMeta = Pick<TemplateField, 'label' | 'type' | 'required' | 'default_value' | 'help_text' | 'options' | 'config'>

/**
 * One field's metadata. The key comes from the body, so it is shown, not
 * edited. Changes go into the editor's draft; Save Draft writes them. A Word
 * template's file defines the label, type, options and whether it's required,
 * so those only read here.
 */
export function FieldDrawer({
  open,
  onOpenChange,
  field,
  readOnly,
  fromWord = false,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  field: FieldView | null
  readOnly: boolean
  fromWord?: boolean
  onApply: (key: string, meta: FieldMeta) => void
}) {
  const [meta, setMeta] = useState<FieldMeta>({ label: '', type: 'text', required: false, default_value: '', help_text: '', options: [], config: {} })
  const [optionsText, setOptionsText] = useState('')
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const formId = useId()

  useResetOnOpen(open, () => {
    if (!field) return
    setMeta({
      label: field.label,
      type: field.type,
      required: field.required,
      default_value: field.default_value,
      help_text: field.help_text,
      options: field.options,
      config: field.config,
    })
    setOptionsText(field.options.join('\n'))
    setAttempted(false)
  })

  function patch(fields: Partial<FieldMeta>) {
    setMeta((prev) => ({ ...prev, ...fields }))
  }

  const isList = meta.type === 'select' || meta.type === 'multi_select'
  const options = optionsText.split('\n').map((o) => o.trim()).filter(Boolean)
  const labelInvalid = attempted && !meta.label.trim()
  const optionsInvalid = attempted && isList && options.length === 0
  const columns = meta.config.columns ?? []

  function apply() {
    setAttempted(true)
    if (!field || !meta.label.trim() || (isList && options.length === 0)) return
    onApply(field.key, {
      ...meta,
      label: meta.label.trim(),
      help_text: meta.help_text.trim(),
      options: isList ? [...new Set(options)] : [],
      config: meta.type === 'table' ? meta.config : {},
    })
    onOpenChange(false)
  }

  return (
    <>
      <AppSheet
        open={open}
        onOpenChange={onOpenChange}
        unsavedValue={readOnly ? undefined : [meta, optionsText]}
        title={readOnly ? 'Field Details' : 'Edit Field'}
        subtitle={field ? `What the form asks for {${field.key}}.` : undefined}
        width={608}
        footer={
          <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
            <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
              {readOnly ? 'Done' : 'Cancel'}
            </Button>
            {!readOnly && (
              <Button type="submit" form={formId} className={BUTTON_SAVE}>
                Apply
              </Button>
            )}
          </SheetFooter>
        }
      >
        <form
          id={formId}
          inert={readOnly || undefined}
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
          className="scrollbar-slim grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row! [&_input]:h-row!"
        >
          <FormSection label="Label, Key and Type" />
          {fromWord && (
            <p className="col-span-2 text-helper text-muted-foreground">
              The label, type, options and whether it is required come from the Word file. Change them there.
            </p>
          )}
          <FilterField label="Label" required className="col-span-2">
            <Input
              value={meta.label}
              readOnly={fromWord}
              autoComplete={NO_AUTOFILL}
              maxLength={200}
              aria-invalid={labelInvalid || undefined}
              className={cn(FIELD_INPUT, labelInvalid && FIELD_INVALID_INPUT)}
              onChange={(e) => patch({ label: e.target.value })}
            />
          </FilterField>
          <FilterField label="Placeholder">
            <ReadOnlyValue>{field ? `{${field.key}}` : '-'}</ReadOnlyValue>
          </FilterField>
          <SelectField label="Type" value={meta.type} disabled={fromWord} options={TYPE_OPTIONS} onChange={(v) => patch({ type: v as TemplateFieldType })} />

          <FormSection label="Answer, Default and Help" />
          <ToggleRow
            className="col-span-2"
            label="Required"
            description="A document cannot be made until it is filled in."
            checked={meta.required}
            disabled={fromWord}
            onCheckedChange={(v) => patch({ required: v })}
          />
          {meta.type !== 'table' && (
            <FilterField label="Default Value" className="col-span-2">
              <Input
                value={meta.default_value}
                autoComplete={NO_AUTOFILL}
                maxLength={5000}
                placeholder="Filled in to start with"
                className={FIELD_INPUT}
                onChange={(e) => patch({ default_value: e.target.value })}
              />
            </FilterField>
          )}
          <FilterField label="Help Text" className="col-span-2">
            <Input
              value={meta.help_text}
              autoComplete={NO_AUTOFILL}
              maxLength={1000}
              placeholder="Shown under the field on the form"
              className={FIELD_INPUT}
              onChange={(e) => patch({ help_text: e.target.value })}
            />
          </FilterField>

          {isList && (
            <>
              <FormSection label="Options" />
              <FilterField label="Options" required className="col-span-2">
                <Textarea
                  value={optionsText}
                  readOnly={fromWord}
                  rows={5}
                  placeholder="One option per line"
                  aria-invalid={optionsInvalid || undefined}
                  className={cn(FIELD_INPUT, 'scrollbar-slim min-h-[120px]', optionsInvalid && FIELD_INVALID_INPUT)}
                  onChange={(e) => setOptionsText(e.target.value)}
                />
              </FilterField>
            </>
          )}
          {meta.type === 'table' && (
            <>
              <FormSection label="Table Columns" />
              <div className="col-span-2 flex items-center justify-between gap-3">
                <span className="text-body text-muted-foreground">
                  {columns.length === 0 ? 'No columns yet.' : columns.map((c) => c.label).join(', ')}
                </span>
                <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setColumnsOpen(true)}>
                  <Table2 size={14} />
                  Edit Columns
                </Button>
              </div>
            </>
          )}
        </form>
      </AppSheet>
      <TableColumnsDrawer
        open={columnsOpen}
        onOpenChange={setColumnsOpen}
        fieldLabel={meta.label || 'this table'}
        config={meta.config}
        readOnly={readOnly}
        onApply={(config: TableConfig) => patch({ config })}
      />
    </>
  )
}
