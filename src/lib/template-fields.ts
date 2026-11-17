import type { TemplateField, TemplateSection } from '@/lib/api/templates'

// The server's placeholder rules (_shared/template-rules.ts), mirrored so the
// editor's fields panel updates as the author types. The server stays the
// authority, and a test pins this copy to it.

const PLACEHOLDER_RE = /\{([a-z][a-z0-9_]{0,62})\}/g
export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,62}$/

// Placeholders the app fills from the document's record, so they never become
// form fields. Mirrors BUILTIN_PLACEHOLDERS in _shared/template-rules.ts.
export const BUILTIN_PLACEHOLDERS = [
  'client_name',
  'client_registered_name',
  'client_registration_number',
  'client_tax_number',
  'client_address',
  'client_city',
  'client_province',
  'client_postal_code',
  'our_registered_name',
  'our_registration_number',
  'our_tax_number',
  'our_address',
  'our_city',
  'our_province',
  'our_postal_code',
  'engagement_name',
  'reference_number',
  'document_date',
] as const

export function isBuiltinPlaceholder(key: string): boolean {
  return (BUILTIN_PLACEHOLDERS as readonly string[]).includes(key)
}

/** Every placeholder key in the body, in the order it first appears. */
export function extractPlaceholders(sections: readonly Pick<TemplateSection, 'body'>[]): string[] {
  const seen: string[] = []
  for (const section of sections) {
    for (const match of section.body.matchAll(PLACEHOLDER_RE)) {
      if (!seen.includes(match[1])) seen.push(match[1])
    }
  }
  return seen
}

/** "contract_type" reads as "Contract Type". */
export function labelFromKey(key: string): string {
  return key
    .split('_')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
}

/** A typed name as a placeholder key: "Contract Type" becomes contract_type. */
export function keyFromLabel(label: string): string {
  const key = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return /^[a-z]/.test(key) ? key.slice(0, 63) : ''
}

export interface FieldView extends TemplateField {
  /** Typed into the body but not saved yet. */
  isNew: boolean
}

/**
 * The order the live fields take: an explicit order from the fields panel
 * wins; without one, saved fields keep their place and a new placeholder's
 * field goes after them, in body order. The server's orderFieldKeys, mirrored.
 */
export function orderFieldKeys(
  placeholderKeys: readonly string[],
  savedOrder: ReadonlyMap<string, number>,
  order: readonly string[],
): string[] {
  const rank = (key: string, i: number): [number, number] => {
    const explicit = order.indexOf(key)
    if (explicit >= 0) return [0, explicit]
    const saved = savedOrder.get(key)
    return saved !== undefined ? [1, saved] : [2, i]
  }
  return placeholderKeys
    .map((key, i) => ({ key, r: rank(key, i) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1])
    .map((x) => x.key)
}

/**
 * The fields as the next save will leave them: one per placeholder (saved
 * metadata kept, edits applied) in the order orderFieldKeys gives, then the
 * fields whose placeholder has gone, flagged orphaned, unless marked for
 * deletion.
 */
export function previewFields(
  saved: readonly TemplateField[],
  sections: readonly TemplateSection[],
  edits: Readonly<Record<string, Partial<TemplateField>>>,
  deleteKeys: readonly string[],
  order: readonly string[] = [],
): FieldView[] {
  // A field saved under a built-in's name goes on the next save, as on the server.
  const own = saved.filter((f) => !isBuiltinPlaceholder(f.key))
  const byKey = new Map(own.map((f) => [f.key, f]))
  const savedOrder = new Map(own.filter((f) => !f.is_orphaned).map((f) => [f.key, f.sort_order]))
  const keys = orderFieldKeys(
    extractPlaceholders(sections).filter((k) => !isBuiltinPlaceholder(k)),
    savedOrder,
    order,
  )
  const out: FieldView[] = keys.map((key, i) => {
    const base = byKey.get(key)
    return {
      ...(base ?? {
        key,
        label: labelFromKey(key),
        type: 'text',
        required: false,
        default_value: '',
        help_text: '',
        options: [],
        config: {},
      }),
      ...edits[key],
      key,
      sort_order: i,
      is_orphaned: false,
      isNew: !base,
    }
  })
  for (const field of own) {
    if (keys.includes(field.key) || deleteKeys.includes(field.key)) continue
    out.push({ ...field, ...edits[field.key], is_orphaned: true, isNew: false })
  }
  return out
}
