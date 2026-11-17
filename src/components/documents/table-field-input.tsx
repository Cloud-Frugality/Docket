import { CircleMinus, Plus } from 'lucide-react'
import { useId } from 'react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { DateField } from '@/components/shared/date-fields'
import { GradeSelect, RateInput, SEAMLESS_SELECT } from '@/components/shared/pricing-grid'
import { GRID_TH, GRID_THEAD, TABLE_EMPTY } from '@/components/shared/table-chrome'
import { LEVELS, RESOURCE_ROLES } from '@/lib/constants'
import { formatCurrencyAmount } from '@/lib/format'
import { columnTotal } from '@/lib/document-form'
import type { TableColumn, TemplateField } from '@/lib/api/templates'

type Row = Record<string, string>

// The cell input for a plain text or number column: no chrome of its own.
const SEAMLESS_INPUT = cn(
  'h-full w-full rounded-none border border-transparent bg-transparent px-3 text-body shadow-none dark:bg-transparent',
  'focus-visible:border-ring focus-visible:ring-0',
)

function optionsOf(column: TableColumn): readonly string[] {
  if (column.source === 'rate_card_roles') return RESOURCE_ROLES
  if (column.source === 'rate_card_levels') return LEVELS
  return column.options ?? []
}

function Cell({ column, value, symbol, onChange }: { column: TableColumn; value: string; symbol: string; onChange: (v: string) => void }) {
  const id = useId()
  switch (column.type) {
    case 'currency':
      return <RateInput value={value} symbol={symbol} onChange={onChange} />
    case 'select':
      return <GradeSelect value={value} placeholder={column.label} options={optionsOf(column)} onChange={onChange} />
    case 'date':
      return <DateField id={id} value={value} placeholder="Pick a date" onChange={onChange} triggerClassName={SEAMLESS_SELECT} />
    case 'number':
      return <Input inputMode="decimal" value={value} aria-label={column.label} className={cn(SEAMLESS_INPUT, 'text-right tabular-nums')} onChange={(e) => onChange(e.target.value)} />
    default:
      return <Input value={value} aria-label={column.label} maxLength={2000} className={SEAMLESS_INPUT} onChange={(e) => onChange(e.target.value)} />
  }
}

/**
 * A table field as an editable grid, like the rate card's: the last row adds
 * another, every other row removes itself. Totals show under the columns the
 * template totals.
 */
export function TableFieldInput({
  field,
  rows,
  symbol,
  onChange,
}: {
  field: TemplateField
  rows: Row[]
  /** The document currency's symbol, for money columns. */
  symbol: string
  onChange: (rows: Row[]) => void
}) {
  const columns = field.config.columns ?? []
  const totals = field.config.show_totals ?? []
  const canAdd = field.config.allow_add_rows !== false
  const minRows = field.config.min_rows ?? 0
  const patch = (i: number, key: string, value: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)))
  const add = () => onChange([...rows, {}])

  const addButton = (
    <button
      type="button"
      onClick={add}
      aria-label={`Add a row to ${field.label}`}
      title="Add row"
      className="mx-auto flex size-6 cursor-pointer items-center justify-center rounded-badge bg-primary text-primary-foreground transition-colors hover:bg-primary-hover"
    >
      <Plus size={14} strokeWidth={2} />
    </button>
  )

  return (
    <div className="scrollbar-slim overflow-x-auto rounded-card border border-border bg-background">
      <table className="w-full border-collapse text-label text-foreground">
        <thead className={GRID_THEAD}>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn(GRID_TH, (c.type === 'number' || c.type === 'currency') && 'text-right')}>
                {c.type === 'currency' ? `${c.label} (${symbol})` : c.label}
              </th>
            ))}
            {canAdd && <th className={cn(GRID_TH, 'w-[52px] px-1 text-center')}>Add</th>}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className={TABLE_EMPTY}>
                No rows yet.
              </td>
              {canAdd && <td className="h-row border-l border-border text-center align-middle">{addButton}</td>}
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr key={i} className="border-b border-border">
                {columns.map((c, ci) => (
                  <td key={c.key} className={cn('h-row p-0', ci > 0 && 'border-l border-border')}>
                    <Cell column={c} value={row[c.key] ?? ''} symbol={symbol} onChange={(v) => patch(i, c.key, v)} />
                  </td>
                ))}
                {canAdd && (
                  <td className="h-row border-l border-border text-center align-middle">
                    {i === rows.length - 1 ? (
                      addButton
                    ) : (
                      <button
                        type="button"
                        onClick={() => onChange(rows.filter((_, j) => j !== i))}
                        disabled={rows.length <= minRows}
                        aria-label="Remove row"
                        className="cursor-pointer text-muted-foreground transition-colors hover:text-error disabled:opacity-50"
                      >
                        <CircleMinus size={16} strokeWidth={1.5} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))
          )}
          {totals.length > 0 && rows.length > 0 && (
            <tr className="bg-card">
              {columns.map((c, ci) => (
                <td key={c.key} className={cn('h-row px-3 tabular-nums', ci > 0 && 'border-l border-border', totals.includes(c.key) && 'text-right')}>
                  {totals.includes(c.key)
                    ? `${c.type === 'currency' ? `${symbol} ` : ''}${formatCurrencyAmount(columnTotal(rows, c.key, c.type === 'currency'))}`
                    : ci === 0
                      ? 'Total'
                      : ''}
                </td>
              ))}
              {canAdd && <td className="border-l border-border" />}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
