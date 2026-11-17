import { useId } from 'react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FIELD_INPUT, FIELD_INVALID_INPUT, NO_AUTOFILL, SelectField } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { DateField } from '@/components/shared/date-fields'
import { ToggleRow } from '@/components/shared/toggle-row'
import { TickSelect } from '@/components/shared/tick-select'
import { TableFieldInput } from '@/components/documents/table-field-input'
import { formatMoneyInput } from '@/lib/format'
import type { FormValue } from '@/lib/document-form'
import type { TemplateField } from '@/lib/api/templates'

/** Whether a field takes the form's full width rather than one column. */
export function isWideField(field: TemplateField): boolean {
  return ['textarea', 'multi_select', 'boolean', 'table'].includes(field.type)
}

/** One template field as a form input, chosen by its type. */
export function DocumentFieldInput({
  field,
  value,
  invalid,
  symbol,
  currency,
  onChange,
}: {
  field: TemplateField
  value: FormValue | undefined
  /** Set after a blocked save on a required field left empty. */
  invalid: boolean
  /** The document currency's symbol and code, for money. */
  symbol: string
  currency: string
  onChange: (value: FormValue) => void
}) {
  const id = useId()
  const text = typeof value === 'string' ? value : ''
  const label = field.type === 'currency' ? `${field.label} (${currency})` : field.label
  const help = field.help_text && <span className="text-helper text-muted-foreground">{field.help_text}</span>

  if (field.type === 'boolean') {
    return <ToggleRow className="col-span-2" label={field.label} description={field.help_text || undefined} checked={value === true} onCheckedChange={onChange} />
  }

  if (field.type === 'select') {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <SelectField
          id={id}
          label={field.label}
          required={field.required}
          placeholder={`Select ${field.label}`}
          value={text}
          invalid={invalid}
          options={field.options}
          onChange={onChange}
          searchable={field.options.length > 8}
        />
        {help}
      </div>
    )
  }

  if (field.type === 'multi_select') {
    const picked = Array.isArray(value) ? (value as string[]) : []
    return (
      <FilterField label={field.label} required={field.required} className="col-span-2">
        <div className={cn('flex flex-wrap gap-x-5 gap-y-2 rounded-card border px-3 py-2.5', invalid ? 'border-warning/45' : 'border-border')}>
          {field.options.map((o) => {
            const on = picked.includes(o)
            const toggle = () => onChange(on ? picked.filter((p) => p !== o) : [...picked, o])
            return (
              <span key={o} className="flex items-center gap-2 text-body">
                <TickSelect checked={on} onSelect={toggle} label={o} />
                <button type="button" onClick={toggle} className="cursor-pointer">
                  {o}
                </button>
              </span>
            )
          })}
        </div>
        {help}
      </FilterField>
    )
  }

  if (field.type === 'table') {
    return (
      <FilterField label={field.label} required={field.required} className="col-span-2">
        <TableFieldInput field={field} rows={Array.isArray(value) ? (value as Record<string, string>[]) : []} symbol={symbol} onChange={onChange} />
        {help}
      </FilterField>
    )
  }

  return (
    <FilterField label={label} required={field.required} htmlFor={field.type === 'date' ? undefined : id} className={cn(field.type === 'textarea' && 'col-span-2')}>
      {field.type === 'textarea' ? (
        <Textarea
          id={id}
          value={text}
          rows={5}
          maxLength={20000}
          aria-invalid={invalid || undefined}
          className={cn(FIELD_INPUT, 'min-h-[120px]', invalid && FIELD_INVALID_INPUT)}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : field.type === 'date' ? (
        <DateField id={id} value={text} placeholder="Pick a date" invalid={invalid} onChange={onChange} />
      ) : (
        <Input
          id={id}
          value={text}
          autoComplete={NO_AUTOFILL}
          inputMode={field.type === 'number' || field.type === 'currency' ? 'decimal' : undefined}
          maxLength={2000}
          aria-invalid={invalid || undefined}
          className={cn(FIELD_INPUT, (field.type === 'number' || field.type === 'currency') && 'tabular-nums', invalid && FIELD_INVALID_INPUT)}
          onChange={(e) => onChange(field.type === 'currency' ? formatMoneyInput(e.target.value) : e.target.value)}
        />
      )}
      {help}
    </FilterField>
  )
}
