import type { FieldValue, GenerationForm } from '@/lib/api/generated-documents'
import type { TemplateField } from '@/lib/api/templates'
import { parseMoneyInput } from '@/lib/format'

// The new-document form's values as typed: text for every input (numbers and
// money included, so a half-typed value survives), a yes/no, picked options,
// or a table's rows of text cells.
export type FormValue = string | boolean | string[] | Record<string, string>[]

/** Each field's starting value: its default, or empty. A table starts with its minimum rows. */
export function initialValues(fields: readonly TemplateField[]): Record<string, FormValue> {
  const values: Record<string, FormValue> = {}
  for (const f of fields) {
    if (f.type === 'boolean') values[f.key] = ['true', 'yes'].includes(f.default_value.trim().toLowerCase())
    else if (f.type === 'multi_select') values[f.key] = f.default_value.split(',').map((v) => v.trim()).filter((v) => f.options.includes(v))
    else if (f.type === 'table') values[f.key] = Array.from({ length: f.config.min_rows ?? 0 }, () => ({}))
    else if (f.type === 'select') values[f.key] = f.options.includes(f.default_value) ? f.default_value : ''
    else values[f.key] = f.default_value
  }
  return values
}

/** A required field with nothing in it. A yes/no always has an answer. */
export function isMissing(field: TemplateField, value: FormValue | undefined): boolean {
  if (!field.required || field.type === 'boolean') return false
  if (Array.isArray(value)) return value.length === 0
  return typeof value !== 'string' || !value.trim()
}

function toNumber(text: string, money: boolean): number | null {
  if (!text.trim()) return null
  if (money) return parseMoneyInput(text)
  const n = Number(text.replace(/\s/g, ''))
  return Number.isFinite(n) ? n : null
}

/** The values as the server takes them: numbers as numbers, blanks as null. */
export function toPayloadValues(fields: readonly TemplateField[], values: Readonly<Record<string, FormValue>>): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {}
  for (const f of fields) {
    const value = values[f.key]
    if (f.type === 'number' || f.type === 'currency') {
      out[f.key] = typeof value === 'string' ? toNumber(value, f.type === 'currency') : null
    } else if (f.type === 'table') {
      const columns = f.config.columns ?? []
      out[f.key] = ((value as Record<string, string>[] | undefined) ?? []).map((row) => {
        const cells: Record<string, string | number> = {}
        for (const c of columns) {
          const cell = row[c.key] ?? ''
          if (!cell.trim()) continue
          const n = c.type === 'number' || c.type === 'currency' ? toNumber(cell, c.type === 'currency') : null
          cells[c.key] = n ?? cell
        }
        return cells
      })
    } else if (typeof value === 'string') {
      out[f.key] = value.trim() ? value : null
    } else {
      out[f.key] = value ?? null
    }
  }
  return out
}

/** Whether a section's condition holds for the values so far. No condition always holds. */
export function conditionHolds(section: GenerationForm['sections'][number], values: Readonly<Record<string, FormValue>>): boolean {
  if (!section.includeIf) return true
  const value = values[section.includeIf.field]
  return Array.isArray(value) ? (value as unknown[]).includes(section.includeIf.equals) : String(value ?? '') === section.includeIf.equals
}

/** A column's total over the rows, for a table that shows one. */
export function columnTotal(rows: readonly Record<string, string>[], key: string, money: boolean): number {
  return rows.reduce((sum, row) => sum + (toNumber(row[key] ?? '', money) ?? 0), 0)
}
