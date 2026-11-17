import { format, parseISO } from 'date-fns'
import { CURRENCY_SYMBOLS } from '@/lib/constants'

// Money with its currency's symbol in front: R 232 800.
export function formatCurrency(value: number, currency: string) {
  return `${CURRENCY_SYMBOLS[currency] ?? currency} ${formatCurrencyAmount(value)}`
}

// The figure without the symbol, for money columns that pin the symbol to the
// left of the cell themselves.
export function formatCurrencyAmount(value: number) {
  return new Intl.NumberFormat('en-ZA', { maximumFractionDigits: 0 }).format(value)
}

// Abbreviated for card metric cells, where a full R 232 800 crowds the label.
// Under 1 000 stays exact. Billions aren't abbreviated further: a figure that
// large is more likely a data error, and R 1.2B reads as a typo.
export function formatCurrencyCompact(value: number, currency: string) {
  const abs = Math.abs(value)
  if (abs < 1000) return formatCurrency(value, currency)

  // Sign goes outside the symbol, so a negative reads -R 233K and not R -233K.
  const sign = value < 0 ? '-' : ''
  // The unit comes from the rounded magnitude: 999 500 rounds to 1000K, which
  // should read R 1M.
  const [divisor, suffix] = abs < 999_500 ? [1000, 'K'] : [1_000_000, 'M']
  const scaled = abs / divisor
  // One decimal below 10 (R 1.3M), none above (R 233K).
  const digits = scaled < 10 ? 1 : 0
  return `${sign}${CURRENCY_SYMBOLS[currency] ?? currency} ${Number(scaled.toFixed(digits))}${suffix}`
}

// The organisation's time zone and date format. The team context sets these
// when the organisation loads, so every date on screen follows them.
let dateFormat = 'dd MMM yyyy'
let timeZone: string | undefined

export function setDateSettings(settings: { dateFormat: string; timeZone: string }) {
  dateFormat = settings.dateFormat
  timeZone = settings.timeZone
}

/** Today (or `daysAhead` from it) in the organisation's time zone, as yyyy-MM-dd. */
export function localIsoDate(daysAhead = 0): string {
  // en-CA formats as yyyy-mm-dd.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + daysAhead)
  return d.toISOString().slice(0, 10)
}

export function formatDate(value: string | null | undefined) {
  if (!value) return '-'
  // parseISO reads a plain yyyy-MM-dd as local midnight, so the day never shifts.
  return format(parseISO(value.slice(0, 10)), dateFormat)
}

// A real instant's date, in the reader's own zone.
export function formatInstantDate(value: string | null | undefined) {
  if (!value) return '-'
  return format(new Date(value), dateFormat)
}

// A real instant with the time, for history rows where several entries share a day.
export function formatDateTime(value: string | null | undefined) {
  if (!value) return '-'
  return format(new Date(value), `${dateFormat} HH:mm`)
}

// Compact date range for a card footer. Shared parts collapse: same month gives
// "01–31 Jul", same year "01 Jul – 15 Aug". In UTC for the same reason as
// formatDate.
export function formatDateRangeCompact(from: string | null | undefined, to: string | null | undefined) {
  if (!from || !to) return '-'
  const f = new Date(from)
  const t = new Date(to)
  const part = (d: Date, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-ZA', { timeZone: 'UTC', ...opts }).format(d)
  const day = (d: Date) => part(d, { day: '2-digit' })
  const mon = (d: Date) => part(d, { month: 'short' })
  const yr = (d: Date) => part(d, { year: 'numeric' })
  const sameYear = f.getUTCFullYear() === t.getUTCFullYear()
  const sameMonth = sameYear && f.getUTCMonth() === t.getUTCMonth()
  if (sameMonth) return `${day(f)}–${day(t)} ${mon(t)}`
  if (sameYear) return `${day(f)} ${mon(f)} – ${day(t)} ${mon(t)}`
  return `${day(f)} ${mon(f)} ${yr(f)} – ${day(t)} ${mon(t)} ${yr(t)}`
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

// Country name from the runtime's data, the same source as the country
// dropdowns. Falls back to the raw code for anything it can't map.
export function countryName(code: string | null | undefined) {
  if (!code) return '-'
  try {
    return regionNames.of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}

// Engagement type as an initialism for the card footer. Types are editable, so
// it's worked out from the capital of each word ("Proof of Concept" is POC). A
// one-word name stays whole.
export function engagementTypeShort(type: string | null | undefined) {
  if (!type) return '-'
  const words = type.trim().split(/\s+/)
  if (words.length < 2) return type
  return words.map((w) => w[0]).filter((c) => c === c.toUpperCase()).join('').toUpperCase()
}

// ── Money as you type ────────────────────────────────────────────────────────
// A currency field has to stay legible while typed, and <input type="number">
// refuses grouped values, so these keep a text input readable instead.

/**
 * Group an in-progress money string the en-ZA way, leaving the typed decimals
 * alone. Tolerant because it runs on every keystroke: stray characters are
 * dropped, a trailing "." survives, and only the first separator counts.
 */
export function formatMoneyInput(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[^\d.,]/g, '').replace(/,/g, '.')
  if (!cleaned) return ''

  const firstDot = cleaned.indexOf('.')
  const whole = (firstDot === -1 ? cleaned : cleaned.slice(0, firstDot)).replace(/\D/g, '')
  // Capped at cents.
  const fraction = firstDot === -1 ? null : cleaned.slice(firstDot + 1).replace(/\D/g, '').slice(0, 2)

  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  if (fraction === null) return grouped
  // A trailing separator is kept so "250." can become "250.5".
  return `${grouped || '0'}.${fraction}`
}

/** The number behind a formatted money string, or null when there is none. */
export function parseMoneyInput(raw: string): number | null {
  const cleaned = String(raw ?? '').replace(/[^\d.,]/g, '').replace(/,/g, '.')
  if (!cleaned || cleaned === '.') return null
  const firstDot = cleaned.indexOf('.')
  const whole = (firstDot === -1 ? cleaned : cleaned.slice(0, firstDot)).replace(/\D/g, '')
  const fraction = firstDot === -1 ? '' : cleaned.slice(firstDot + 1).replace(/\D/g, '').slice(0, 2)
  const value = Number(`${whole || '0'}.${fraction || '0'}`)
  return Number.isFinite(value) ? value : null
}
