import type { TemplateField } from '@/lib/api/templates'
import { formatCurrencyAmount } from '@/lib/format'
import { isBuiltinPlaceholder, labelFromKey } from '@/lib/template-fields'

// The editor's Preview tab: every placeholder filled with a sample of its
// field's type, so an author sees the document's shape before anyone fills it in.

const PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,62})\}/g

function sampleCell(type: string, label: string, row: number, symbol: string, options: readonly string[] = []): string {
  switch (type) {
    case 'number':
      return String(row * 10)
    case 'currency':
      return `${symbol} ${formatCurrencyAmount(row * 1250)}.00`
    case 'date':
      return `2026-0${row}-01`
    case 'select':
      return options[row - 1] ?? options[0] ?? `${label} ${row}`
    default:
      return `${label} ${row}`
  }
}

/** A table field's sample: its columns over two rows, and a totals row when
 *  any column totals. Pipes in labels are escaped so they cannot split a cell. */
function sampleTable(field: Pick<TemplateField, 'label' | 'config'>, symbol: string): string {
  const columns = field.config.columns ?? []
  if (columns.length === 0) return `*${field.label}: a table with no columns yet.*`
  const esc = (s: string) => s.replace(/\|/g, '\\|')
  const rows = [1, 2].map((r) => `| ${columns.map((c) => esc(sampleCell(c.type, c.label, r, symbol, c.options))).join(' | ')} |`)
  const totals = field.config.show_totals ?? []
  if (totals.length) {
    rows.push(
      `| ${columns
        .map((c, i) => (totals.includes(c.key) ? `**${esc(c.type === 'currency' ? `${symbol} ${formatCurrencyAmount(3750)}.00` : '30')}**` : i === 0 ? '**Total**' : ''))
        .join(' | ')} |`,
    )
  }
  return ['', `| ${columns.map((c) => esc(c.label)).join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, ...rows, ''].join('\n')
}

/** One field's sample, as Markdown. A default value wins where there is one.
 *  Money shows the organisation's currency symbol. */
export function sampleValue(field: Pick<TemplateField, 'label' | 'type' | 'default_value' | 'options' | 'config'>, symbol: string): string {
  if (field.type === 'table') return sampleTable(field, symbol)
  if (field.default_value) return field.default_value
  switch (field.type) {
    case 'textarea':
      return `*${field.label}: a paragraph or more written when the document is made.*`
    case 'select':
      return field.options[0] ?? field.label
    case 'multi_select':
      return field.options.slice(0, 2).join(', ') || field.label
    case 'boolean':
      return 'Yes'
    default:
      return sampleCell(field.type, field.label, 1, symbol, field.options)
  }
}

/** The body with each known placeholder filled; an unknown one is left
 *  visible, marked, so a typo shows. A built-in shows its name in italics. */
export function fillPlaceholders(
  body: string,
  fields: readonly Pick<TemplateField, 'key' | 'label' | 'type' | 'default_value' | 'options' | 'config'>[],
  symbol: string,
): string {
  const byKey = new Map(fields.map((f) => [f.key, f]))
  return body.replace(PLACEHOLDER_RE, (whole, key: string) => {
    if (isBuiltinPlaceholder(key)) return `*${labelFromKey(key)}*`
    const field = byKey.get(key)
    return field ? sampleValue(field, symbol) : `**${whole}**`
  })
}
