import { useState } from 'react'
import { CirclePlus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { FIELD_INPUT, FormSection, NO_AUTOFILL, SelectField } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { useDocumentCategories, useSaveDocumentCategory } from '@/hooks/use-teams'
import {
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  MAX_CATEGORY_FIELDS,
  MAX_FIELD_LABEL,
  type CategoryField,
  type FieldType,
} from '@/lib/document-types'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY, SWITCHED_OFF } from '@/lib/ui-classes'

const TILE = 'rounded-card border border-border bg-surface-raised px-4'
const TYPE_OPTIONS = FIELD_TYPES.map((t) => ({ value: t, label: FIELD_TYPE_LABELS[t] }))
// A choice field's options are typed on one line.
const choicesOf = (text: string) => [...new Set(text.split(',').map((c) => c.trim()).filter(Boolean))]

// A field as it is being typed: its choices are still one line of text.
type Draft = Omit<CategoryField, 'options'> & { choices: string }
const draftOf = (fields: CategoryField[]): Draft[] => fields.map(({ options, ...f }) => ({ ...f, choices: options.join(', ') }))
const fieldsOf = (drafts: Draft[]): CategoryField[] =>
  drafts.map(({ choices, ...f }) => ({ ...f, label: f.label.trim(), options: f.type === 'choice' ? choicesOf(choices) : [] }))

/**
 * The fields of its own that a document category asks of each file: a
 * contract's counterparty, an invoice's amount. Pick a category, then say
 * what its files answer. Saved a category at a time.
 */
export function CategoryFieldsEditor({ open }: { open: boolean }) {
  const categories = useDocumentCategories(open)
  const save = useSaveDocumentCategory()
  const [categoryId, setCategoryId] = useState('')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const category = categories.data?.find((c) => c.id === categoryId)

  function pick(id: string) {
    setCategoryId(id)
    setDrafts(draftOf(categories.data?.find((c) => c.id === id)?.fields ?? []))
  }
  const change = (key: string, patch: Partial<Draft>) => setDrafts((all) => all.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  const next = fieldsOf(drafts)
  const dirty = !!category && JSON.stringify(next) !== JSON.stringify(category.fields)
  const incomplete = next.some((f) => !f.label || (f.type === 'choice' && f.options.length === 0))

  // The hook reports a failure itself.
  async function saveFields() {
    if (!category) return
    try {
      await save.mutateAsync({
        categoryId: category.id,
        // The rest of the category rides along as it is.
        name: category.name,
        code: category.code,
        retentionYears: category.retentionYears,
        isActive: category.isActive,
        isBinding: category.isBinding,
        engagementTypeIds: category.engagementTypeIds,
        businessUnitIds: category.businessUnitIds,
        fields: next,
      })
    } catch {
      // Already shown.
    }
  }

  return (
    <div className="flex flex-col gap-3 [&_button[role=combobox]]:h-row! [&_input]:h-row!">
      <FormSection label="Fields for a Category" />
      <SelectField
        label="Document Category"
        placeholder="Select Category"
        value={categoryId}
        options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
        onChange={pick}
        contentClassName="max-h-48"
        searchable
      />
      {category && (
        <>
          {drafts.length === 0 && <p className="text-helper text-muted-foreground">This category asks for nothing of its own yet.</p>}
          {drafts.map((draft) => (
            <div key={draft.key} className={cn(TILE, 'flex flex-col gap-3 py-3.5')}>
              <div className="flex items-end gap-3">
                <FilterField label="Field Name" className="min-w-0 flex-1">
                  <Input
                    value={draft.label}
                    placeholder="Example: Counterparty"
                    autoComplete={NO_AUTOFILL}
                    spellCheck={false}
                    maxLength={MAX_FIELD_LABEL}
                    className={FIELD_INPUT}
                    onChange={(e) => change(draft.key, { label: e.target.value })}
                  />
                </FilterField>
                <div className="w-[130px] shrink-0">
                  <SelectField label="Type" value={draft.type} options={TYPE_OPTIONS} onChange={(type) => change(draft.key, { type: type as FieldType })} />
                </div>
                <CardHeaderButton
                  icon={Trash2}
                  label={`Remove ${draft.label || 'this field'}`}
                  className="mb-2"
                  danger
                  onClick={() => setDrafts((all) => all.filter((d) => d.key !== draft.key))}
                />
              </div>
              {draft.type === 'choice' && (
                <FilterField label="Choices">
                  <Input
                    value={draft.choices}
                    placeholder="Low, Medium, High"
                    autoComplete={NO_AUTOFILL}
                    spellCheck={false}
                    className={FIELD_INPUT}
                    onChange={(e) => change(draft.key, { choices: e.target.value })}
                  />
                  <span className="text-helper text-muted-foreground">Separate each choice with a comma.</span>
                </FilterField>
              )}
              <label className={cn('flex cursor-pointer items-center justify-between gap-4 transition-opacity', !draft.required && SWITCHED_OFF)}>
                <span className="text-body text-foreground">Required</span>
                <Switch checked={draft.required} onCheckedChange={(required) => change(draft.key, { required })} />
              </label>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={PANEL_BUTTON}
              disabled={drafts.length >= MAX_CATEGORY_FIELDS}
              // A key of its own, so renaming the field later keeps every file's answer.
              onClick={() => setDrafts((all) => [...all, { key: crypto.randomUUID(), label: '', type: 'text', choices: '', required: false }])}
            >
              <CirclePlus size={14} />
              Add Field
            </Button>
            {dirty && (
              <span className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => pick(category.id)}>
                  Cancel
                </Button>
                <Button type="button" size="sm" className={PANEL_BUTTON_PRIMARY} disabled={incomplete || save.isPending} onClick={() => void saveFields()}>
                  {save.isPending ? <Spinner /> : null}
                  Save Fields
                </Button>
              </span>
            )}
          </div>
          <p className="text-helper text-muted-foreground">
            A file of this category answers these in its details. A required field must be filled before its details can be saved.
          </p>
        </>
      )}
    </div>
  )
}
