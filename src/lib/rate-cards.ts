import type { RateCard } from '@/types/entities'
import { DAY_MS } from '@/lib/constants'

export const STANDARD_RATE_CARD_LABEL = 'Standard Rate Card'

/** What an engagement-type-less card prices: anything. */
export const ANY_ENGAGEMENT_TYPE_LABEL = 'Any Engagement Type'

// A card's scope is the pair of client and engagement type, so a client's cards
// for two types version separately and neither can succeed the other.
/** The fields a card's scope and lifecycle are read from: a full card, or the
 *  summary the shell downloads. */
export type RateCardScope = Pick<RateCard, 'id' | 'clientId' | 'engagementTypeId' | 'effectiveFrom' | 'effectiveTo' | 'status'>

export function rateCardScopeKey(card: Pick<RateCard, 'clientId' | 'engagementTypeId'>): string {
  return `${card.clientId ?? ''}|${card.engagementTypeId ?? ''}`
}

// Versions are derived, never stored: within a scope the cards ordered by
// effective date read as V1.0, V1.1, … Every screen must use this one function,
// or a card could show different versions in different places.
export function deriveRateCardVersions(
  cards: Pick<RateCard, 'id' | 'clientId' | 'engagementTypeId' | 'effectiveFrom'>[],
): Map<string, string> {
  const byScope = new Map<string, (typeof cards)[number][]>()
  for (const card of cards) {
    const scope = rateCardScopeKey(card)
    byScope.set(scope, [...(byScope.get(scope) ?? []), card])
  }

  const versionById = new Map<string, string>()
  for (const scoped of byScope.values()) {
    ;[...scoped]
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id.localeCompare(b.id))
      .forEach((card, i) => versionById.set(card.id, `V1.${i}`))
  }
  return versionById
}

// Rates need an Active card covering today, so a scope goes unpriced the day
// after its card ends. Nothing can force a successor to exist in time, so the
// app warns once the end is this close.
const RATE_CARD_EXPIRY_WARNING_DAYS = 60

// In-force cards ending within `withinDays` with no Active successor. A Draft
// successor doesn't count because it doesn't price anything; an open-ended card
// never expires.
export function expiringRateCards<T extends RateCardScope>(
  cards: T[],
  todayIso: string,
  withinDays: number = RATE_CARD_EXPIRY_WARNING_DAYS,
): { card: T; daysLeft: number }[] {
  const out: { card: T; daysLeft: number }[] = []
  for (const card of cards) {
    if (card.status !== 'Active' || !card.effectiveTo) continue
    // Only the card actually in force can leave a gap behind it.
    if (card.effectiveFrom > todayIso || card.effectiveTo < todayIso) continue
    const daysLeft = Math.round((utcMidnight(card.effectiveTo) - utcMidnight(todayIso)) / DAY_MS)
    if (daysLeft > withinDays) continue
    // Succession runs within the full scope: a client's Professional Services
    // card expiring is not covered by their Managed Services card starting.
    const scope = rateCardScopeKey(card)
    // A successor has to start where this card stops. One that starts weeks
    // later leaves the very gap this warning is for.
    const dayAfter = new Date(utcMidnight(card.effectiveTo) + DAY_MS).toISOString().slice(0, 10)
    const hasSuccessor = cards.some(
      (c) =>
        c.id !== card.id &&
        c.status === 'Active' &&
        rateCardScopeKey(c) === scope &&
        c.effectiveFrom > card.effectiveTo! &&
        c.effectiveFrom <= dayAfter,
    )
    if (!hasSuccessor) out.push({ card, daysLeft })
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft)
}

// Dates are plain yyyy-MM-dd, compared at UTC midnight so no time zone shifts
// the day.
function utcMidnight(date: string): number {
  return Date.parse(`${date.slice(0, 10)}T00:00:00Z`)
}
