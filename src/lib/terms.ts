// The organisation's own words for a client and an engagement: a law firm has
// matters, a builder has projects. Copy is written with the standard words and
// passed through tr() on its way to the screen. Only our own copy goes through
// it, never anything a person typed.

export interface Terms {
  client: string
  clients: string
  engagement: string
  engagements: string
}

export const DEFAULT_TERMS: Terms = {
  client: 'Client',
  clients: 'Clients',
  engagement: 'Engagement',
  engagements: 'Engagements',
}

/** Mirrors MAX_TERM in _shared/terms.ts. */
export const MAX_TERM = 30

const WORD = /\b(an?\s+)?(clients?|engagements?)\b/gi

/** The copy with the standard words swapped for the organisation's. */
export function relabel(copy: string, terms: Terms): string {
  if (terms === DEFAULT_TERMS) return copy
  return copy.replace(WORD, (_, article: string | undefined, word: string) => {
    const term = terms[word.toLowerCase() as keyof Terms]
    // "client" stays lower case, "Client" takes the word as it was typed.
    const swapped = word[0] === word[0].toLowerCase() ? term.toLowerCase() : term
    if (!article) return swapped
    // "an engagement" must not become "an project".
    const a = /^[aeiou]/i.test(swapped) ? 'an' : 'a'
    return `${article[0] === 'A' ? a[0].toUpperCase() + a.slice(1) : a} ${swapped}`
  })
}

let current: Terms = DEFAULT_TERMS

/** Set by the team context as the organisation loads. */
export function setTerms(terms: Partial<Terms> | null | undefined) {
  const next = { ...DEFAULT_TERMS }
  for (const key of Object.keys(next) as (keyof Terms)[]) {
    if (terms?.[key]) next[key] = terms[key]
  }
  const same = (Object.keys(next) as (keyof Terms)[]).every((k) => next[k] === DEFAULT_TERMS[k])
  current = same ? DEFAULT_TERMS : next
}

/** Our copy in the organisation's words. */
export function tr(copy: string): string {
  return relabel(copy, current)
}
