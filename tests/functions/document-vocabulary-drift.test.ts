import { describe, expect, it } from 'vitest'
import { DOCUMENT_EVENTS } from '../../supabase/functions/_shared/document-events.ts'
import { FIELD_TYPES, MAX_CATEGORY_FIELDS, MAX_FIELD_LABEL, MAX_FIELD_VALUE } from '../../supabase/functions/_shared/document-fields.ts'
import * as client from '@/lib/document-types'

describe('history and custom field vocabularies stay in step with the client copy', () => {
  it('history events, each with a label', () => {
    expect(client.DOCUMENT_EVENTS).toEqual(DOCUMENT_EVENTS)
    expect(Object.keys(client.DOCUMENT_EVENT_LABELS).sort()).toEqual([...DOCUMENT_EVENTS].sort())
  })

  it('field types, each with a label, and the limits', () => {
    expect(client.FIELD_TYPES).toEqual(FIELD_TYPES)
    expect(Object.keys(client.FIELD_TYPE_LABELS).sort()).toEqual([...FIELD_TYPES].sort())
    expect(client.MAX_CATEGORY_FIELDS).toBe(MAX_CATEGORY_FIELDS)
    expect(client.MAX_FIELD_LABEL).toBe(MAX_FIELD_LABEL)
    expect(client.MAX_FIELD_VALUE).toBe(MAX_FIELD_VALUE)
  })
})
