import { describe, expect, it } from 'vitest'
import { DEFAULT_TERMS, MAX_TERM, relabel, setTerms, tr } from '@/lib/terms'
import { DEFAULT_TERMS as SERVER_TERMS, MAX_TERM as SERVER_MAX, cleanTerm } from '../../supabase/functions/_shared/terms.ts'

const LAW = { client: 'Customer', clients: 'Customers', engagement: 'Matter', engagements: 'Matters' }
const BUILD = { ...LAW, engagement: 'Order', engagements: 'Orders' }

describe('relabel', () => {
  it('leaves copy alone on the standard words', () => {
    expect(relabel('Select Client', DEFAULT_TERMS)).toBe('Select Client')
  })
  it('swaps each word, one and several', () => {
    expect(relabel('Client and Engagement Type', LAW)).toBe('Customer and Matter Type')
    expect(relabel('All Clients', LAW)).toBe('All Customers')
    expect(relabel('All Engagements', LAW)).toBe('All Matters')
  })
  it('keeps lower case lower', () => {
    expect(relabel("Filed against one of that client's engagements.", LAW)).toBe("Filed against one of that customer's matters.")
  })
  it('fixes the article', () => {
    expect(relabel('This template needs an engagement.', LAW)).toBe('This template needs a matter.')
    expect(relabel('Needs a Client', BUILD)).toBe('Needs a Customer')
    expect(relabel('This template needs an engagement.', BUILD)).toBe('This template needs an order.')
    expect(relabel('An engagement cannot end before it starts.', LAW)).toBe('A matter cannot end before it starts.')
  })
  it('leaves words that only contain one alone', () => {
    expect(relabel('clientele and disengagement', LAW)).toBe('clientele and disengagement')
  })
})

describe('tr', () => {
  it('uses what the organisation set, and the standard word for a blank', () => {
    setTerms({ client: 'Member', clients: '' })
    expect(tr('Client')).toBe('Member')
    expect(tr('Clients')).toBe('Clients')
    setTerms(null)
    expect(tr('Client')).toBe('Client')
  })
})

describe('the server mirror', () => {
  it('has the same words and limit', () => {
    expect(SERVER_TERMS).toEqual(DEFAULT_TERMS)
    expect(SERVER_MAX).toBe(MAX_TERM)
  })
})

describe('cleanTerm', () => {
  it('trims and keeps the word as typed', () => {
    expect(cleanTerm('  Work   Order ')).toEqual({ value: 'Work Order' })
    expect(cleanTerm('Mandat')).toEqual({ value: 'Mandat' })
  })
  it('refuses a blank, a long one and anything but letters', () => {
    expect(cleanTerm('  ')).toHaveProperty('error')
    expect(cleanTerm('x'.repeat(MAX_TERM + 1))).toHaveProperty('error')
    expect(cleanTerm('Client 2')).toHaveProperty('error')
    expect(cleanTerm('<b>')).toHaveProperty('error')
    expect(cleanTerm(7)).toHaveProperty('error')
  })
})
