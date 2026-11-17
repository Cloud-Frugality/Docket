import { flushSync } from 'react-dom'

/**
 * Runs a card fold as a view transition. The update lands at once (flushSync,
 * so effects that measure the grid run in the same frame) and the browser
 * animates from the old picture to the new one.
 *
 * Not a CSS height transition, because then the layout would pass through
 * in-between heights and anything measuring it, like the grid's page
 * capacity, would read the wrong size.
 *
 * No motion for anyone who asked for less, and a plain update where the
 * browser has no view transitions.
 */
export function foldTransition(update: () => void) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduce || typeof document === 'undefined' || typeof document.startViewTransition !== 'function') {
    update()
    return
  }
  document.startViewTransition(() => flushSync(update))
}

/** A card's view-transition-name: unique per card, and a valid identifier
 *  whatever the id looks like. */
export function cardTransitionName(id: string) {
  return `card-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}
