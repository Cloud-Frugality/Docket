import { cn } from '@/lib/utils'
import { CARD_GAP } from '@/lib/ui-classes'
import { type FilterOption } from '@/components/shared/filter-drawer'
import { countryName } from '@/lib/format'
import type { Engagement } from '@/types/entities'

// Only the countries that actually occur, not the full ISO set.
export function countryOptions(codes: string[]): FilterOption[] {
  return Array.from(new Set(codes.filter(Boolean)))
    .map((code) => ({ value: code, label: countryName(code), flagCode: code }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

export const toOptions = (values: readonly string[]): FilterOption[] => values.map((v) => ({ value: v, label: v }))

// A closed engagement's card is dimmed, and Hide Inactive takes it away.
export function isEngagementLive(e: Engagement) {
  return e.status !== 'closed'
}

// Fixed 290px tracks, so cards keep their size and the row fits more or fewer
// as the pane resizes. Each grid also holds its header row, so the two line up.
export const CLIENT_GRID = cn('card-stagger-list grid grid-cols-[repeat(auto-fill,290px)]', CARD_GAP)
/** Ghost cards on an empty page. Fewer than LOADING_CARDS, since they only
 *  have to show what goes there. */
export const GHOST_CARDS = 6
// Two rows plus one, the odd card saying the list carries on. Never more than
// the grid holds: a scrollbar changes the grid width and sets the capacity
// measurement oscillating.
export const loadingRows = (columns: number, capacity: number) => Math.min(columns * 2 + 1, capacity)
// The same grid, so drilling from clients into engagements doesn't reflow the
// cards under the cursor.
export const ENGAGEMENT_GRID = CLIENT_GRID
// Spans every track, so its width matches the cards below rather than the pane.
export const HEADER_ROW = 'header-after-cards @container col-span-full flex items-center gap-2'

// Archived clients and closed engagements sort behind every live one.
export function retiredRank(entity: { isArchived?: boolean; status?: string }) {
  return entity.isArchived || entity.status === 'closed' ? 1 : 0
}
