import { useQuery } from '@tanstack/react-query'
import {
  deleteRateCard,
  listRateCards,
  listRateCardSummaries,
  saveRateCard,
  type SaveRateCardInput,
} from '@/lib/api/rate-cards'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

const KEY = [QK.rateCards]

const RATE_DATA_KEYS = [KEY]

export function useRateCards(enabled = true) {
  return useQuery({ queryKey: KEY, queryFn: listRateCards, enabled })
}

/** The cards without their rows, for the shell's expiring count. Under the
 *  same root, so every rate-card mutation refreshes it too. `enabled` holds it
 *  back for people without Rate Cards read, who would only get a 403. */
export function useRateCardSummaries(enabled = true) {
  return useQuery({ queryKey: [...KEY, 'summary'], queryFn: listRateCardSummaries, enabled })
}

export function useSaveRateCard() {
  return useInvalidatingMutation(
    RATE_DATA_KEYS,
    (input: SaveRateCardInput) => saveRateCard(input),
    // Also covers the list's enable/disable switch, which re-saves the card.
    'Unable to save the rate card.',
  )
}

export function useDeleteRateCard() {
  return useInvalidatingMutation(
    RATE_DATA_KEYS,
    (rateCardId: string) => deleteRateCard(rateCardId),
    'Unable to delete the rate card.',
  )
}
