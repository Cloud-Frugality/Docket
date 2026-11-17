import { invokeMutation, invokeQuery } from '@/lib/api/invoke'
import type { RateCard } from '@/types/entities'

const FN = 'rate_card_administration' as const

export function listRateCards() {
  return invokeQuery<{ rateCards: RateCard[] }>(FN).then((r) => r.rateCards)
}

/** A card without its rows, so the shell's expiry count stays a small
 *  download on every page. */
export type RateCardSummary = Omit<RateCard, 'entries'>

export function listRateCardSummaries() {
  return invokeQuery<{ rateCards: RateCardSummary[] }>(FN, { action: 'summary' }).then((r) => r.rateCards)
}

// No id: the edge function replaces a card's entries wholesale and assigns
// fresh ones.
export interface RateCardEntryInput {
  resourceRole: string
  resourceLevel: string
  costRate: number
  sellRate: number
}

export interface SaveRateCardInput {
  rateCardId?: string
  effectiveFrom: string
  effectiveTo: string
  /** Omit or '' for the standard card. */
  clientId?: string
  /** Omit or '' for a card that prices any engagement type. */
  engagementTypeId?: string
  /** Omitted: the organisation's. Locked, the server uses the organisation's anyway. */
  currency?: string
  /** Omit for Draft. */
  status?: string
  entries: RateCardEntryInput[]
}

// Create a card, or (with rateCardId) update the one being edited. Entries are
// always the complete set for the card.
export function saveRateCard(input: SaveRateCardInput) {
  return invokeMutation<{ message: string; rateCardId: string }>(FN, 'save', input)
}

export function deleteRateCard(rateCardId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete', { rateCardId })
}
