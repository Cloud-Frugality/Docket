import { describe, expect, it } from 'vitest'
import { fillPlaceholders, sampleValue } from '../../src/lib/template-preview'
import type { TemplateField } from '../../src/lib/api/templates'

const field = (key: string, over: Partial<TemplateField> = {}): TemplateField => ({
  key,
  label: 'Thing',
  type: 'text',
  required: false,
  default_value: '',
  help_text: '',
  options: [],
  config: {},
  sort_order: 0,
  is_orphaned: false,
  ...over,
})

describe('sampleValue', () => {
  it('prefers a default and otherwise samples by type', () => {
    expect(sampleValue(field('a', { default_value: 'Acme' }), 'R')).toBe('Acme')
    expect(sampleValue(field('a', { type: 'select', options: ['Gold', 'Silver'] }), 'R')).toBe('Gold')
    expect(sampleValue(field('a', { type: 'boolean' }), 'R')).toBe('Yes')
  })

  it('draws a table as a Markdown table with a totals row', () => {
    const table = sampleValue(
      field('rates', {
        type: 'table',
        config: {
          columns: [
            { key: 'role', label: 'Role', type: 'text' },
            { key: 'rate', label: 'Rate', type: 'currency' },
          ],
          show_totals: ['rate'],
        },
      }),
      '$',
    )
    expect(table).toContain('| Role | Rate |')
    expect(table).toContain('| --- | --- |')
    expect(table).toContain('**Total**')
    expect(table).toMatch(/\$ 2\s500\.00/)
  })
})

describe('fillPlaceholders', () => {
  it('fills known placeholders and marks unknown ones', () => {
    expect(fillPlaceholders('Dear {client}, {typo}', [field('client', { default_value: 'Acme' })], 'R')).toBe('Dear Acme, **{typo}**')
    expect(fillPlaceholders('For {client_name}', [], 'R')).toBe('For *Client Name*')
  })
})
