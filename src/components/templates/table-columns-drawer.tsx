import { useId, useState } from 'react'
import { CircleMinus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { AppSheet } from '@/components/shared/app-sheet'
import { BUTTON_CANCEL, BUTTON_SAVE, FIELD_INPUT, NO_AUTOFILL, useResetOnOpen } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { GradeSelect } from '@/components/shared/pricing-grid'
import { ToggleRow } from '@/components/shared/toggle-row'
import { GRID_TH, GRID_THEAD } from '@/components/shared/table-chrome'
import { notifyError } from '@/lib/notify'
import { TABLE_COLUMN_SOURCES, TABLE_COLUMN_TYPES } from '@/lib/constants'
import { keyFromLabel } from '@/lib/template-fields'
import type { TableColumn, TableConfig } from '@/lib/api/templates'

const TYPE_LABEL: Record<TableColumn['type'], string> = {
  text: 'Text',
  number: 'Number',
  currency: 'Currency',
  select: 'Pick One',
  date: 'Date',
}
const TYPE_OPTIONS = TABLE_COLUMN_TYPES.map((t) => TYPE_LABEL[t])
const typeFromLabel = (label: string) => TABLE_COLUMN_TYPES.find((t) => TYPE_LABEL[t] === label) ?? 'text'
const FIXED_LIST = 'A Fixed List'
const SOURCE_OPTIONS = [FIXED_LIST, ...TABLE_COLUMN_SOURCES.map((s) => s.label)]

interface ColumnDraft {
  id: number
  label: string
  type: TableColumn['type']
  /** One option per line, for a fixed-list select. */
  options: string
  source: TableColumn['source'] | ''
  total: boolean
}

/**
 * A table field's columns, each a label, a type and, for a pick-one column,
 * its options or the rate card list it draws from. Tables are filled in
 * through the form and never changed by AI instruction.
 */
export function TableColumnsDrawer({
  open,
  onOpenChange,
  fieldLabel,
  config,
  readOnly,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  fieldLabel: string
  config: Partial<TableConfig>
  readOnly: boolean
  onApply: (config: TableConfig) => void
}) {
  const [columns, setColumns] = useState<ColumnDraft[]>([])
  const [allowAddRows, setAllowAddRows] = useState(true)
  const [minRows, setMinRows] = useState('1')
  const formId = useId()

  useResetOnOpen(open, () => {
    const cols = config.columns ?? []
    setColumns(
      cols.length
        ? cols.map((c, i) => ({
            id: i,
            label: c.label,
            type: c.type,
            options: (c.options ?? []).join('\n'),
            source: c.source ?? '',
            total: (config.show_totals ?? []).includes(c.key),
          }))
        : [{ id: 0, label: 'Item', type: 'text', options: '', source: '', total: false }],
    )
    setAllowAddRows(config.allow_add_rows !== false)
    setMinRows(String(config.min_rows ?? 1))
  })

  function patch(id: number, fields: Partial<ColumnDraft>) {
    setColumns((prev) => prev.map((c) => (c.id === id ? { ...c, ...fields } : c)))
  }

  function apply() {
    const keys = columns.map((c) => keyFromLabel(c.label))
    if (keys.some((k) => !k)) return notifyError('Every column needs a name that starts with a letter.')
    if (new Set(keys).size !== keys.length) return notifyError('Two columns have the same name.')
    const min = Number(minRows)
    if (!Number.isInteger(min) || min < 0 || min > 100) return notifyError('Minimum rows must be a whole number from 0 to 100.')
    const built: TableColumn[] = columns.map((c, i) => {
      const column: TableColumn = { key: keys[i], label: c.label.trim(), type: c.type }
      if (c.type === 'select') {
        if (c.source) column.source = c.source
        else column.options = c.options.split('\n').map((o) => o.trim()).filter(Boolean)
      }
      return column
    })
    if (built.some((c) => c.type === 'select' && !c.source && !(c.options ?? []).length)) {
      return notifyError('A pick-one column needs options, one per line, or a rate card list.')
    }
    onApply({
      columns: built,
      allow_add_rows: allowAddRows,
      min_rows: min,
      show_totals: columns.filter((c) => c.total && (c.type === 'number' || c.type === 'currency')).map((c) => keyFromLabel(c.label)),
    })
    onOpenChange(false)
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Table Columns"
      subtitle={`The columns of ${fieldLabel}, filled in through the form.`}
      width={820}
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
        className="scrollbar-slim flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5"
      >
        <div className="rounded-card border border-border bg-background">
          <table className="w-full table-fixed border-collapse text-label text-foreground">
            <thead className={GRID_THEAD}>
              <tr>
                <th className={cn(GRID_TH, 'w-[190px]')}>Column</th>
                <th className={cn(GRID_TH, 'w-[130px]')}>Type</th>
                <th className={GRID_TH}>Options</th>
                <th className={cn(GRID_TH, 'w-[70px] px-1 text-center')}>Total</th>
                <th className={cn(GRID_TH, 'w-[52px] px-1 text-center')}>Remove</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.id} className="border-b border-border align-top">
                  <td className="h-row p-0">
                    <Input
                      value={c.label}
                      autoComplete={NO_AUTOFILL}
                      maxLength={100}
                      aria-label="Column name"
                      className="h-row rounded-none border-transparent bg-transparent shadow-none"
                      onChange={(e) => patch(c.id, { label: e.target.value })}
                    />
                  </td>
                  <td className="h-row border-l border-border p-0">
                    <GradeSelect value={TYPE_LABEL[c.type]} placeholder="Type" options={TYPE_OPTIONS} onChange={(v) => patch(c.id, { type: typeFromLabel(v) })} />
                  </td>
                  <td className="border-l border-border p-0">
                    {c.type === 'select' ? (
                      <div className="flex flex-col">
                        <GradeSelect
                          value={c.source ? (TABLE_COLUMN_SOURCES.find((s) => s.value === c.source)?.label ?? FIXED_LIST) : FIXED_LIST}
                          placeholder="Source"
                          options={SOURCE_OPTIONS}
                          onChange={(v) => patch(c.id, { source: TABLE_COLUMN_SOURCES.find((s) => s.label === v)?.value ?? '' })}
                        />
                        {!c.source && (
                          <textarea
                            value={c.options}
                            rows={3}
                            placeholder="One option per line"
                            aria-label="Options"
                            className="scrollbar-slim w-full resize-y border-t border-border bg-transparent px-3 py-2 text-body outline-none"
                            onChange={(e) => patch(c.id, { options: e.target.value })}
                          />
                        )}
                      </div>
                    ) : (
                      <span className="flex h-row items-center px-3 text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="h-row border-l border-border text-center align-middle">
                    <input
                      type="checkbox"
                      aria-label="Show a total"
                      disabled={c.type !== 'number' && c.type !== 'currency'}
                      checked={c.total && (c.type === 'number' || c.type === 'currency')}
                      className="size-4 cursor-pointer accent-primary disabled:cursor-default disabled:opacity-50"
                      onChange={(e) => patch(c.id, { total: e.target.checked })}
                    />
                  </td>
                  <td className="h-row border-l border-border text-center align-middle">
                    <button
                      type="button"
                      disabled={columns.length === 1}
                      onClick={() => setColumns((prev) => prev.filter((x) => x.id !== c.id))}
                      aria-label={`Remove ${c.label || 'column'}`}
                      className="cursor-pointer text-muted-foreground transition-colors hover:text-error disabled:cursor-default disabled:opacity-50"
                    >
                      <CircleMinus size={16} strokeWidth={1.5} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={columns.length >= 20}
            onClick={() =>
              setColumns((prev) => [...prev, { id: Math.max(...prev.map((c) => c.id)) + 1, label: '', type: 'text', options: '', source: '', total: false }])
            }
          >
            <Plus size={14} />
            Add Column
          </Button>
        </div>
        <ToggleRow label="Rows Can Be Added" description="The author adds rows as they fill it in." checked={allowAddRows} onCheckedChange={setAllowAddRows} />
        <FilterField label="Minimum Rows" className="max-w-[180px]">
          <Input
            type="number"
            min={0}
            max={100}
            value={minRows}
            className={cn(FIELD_INPUT, 'h-row!')}
            onChange={(e) => setMinRows(e.target.value)}
          />
        </FilterField>
      </form>
    </AppSheet>
  )
}
