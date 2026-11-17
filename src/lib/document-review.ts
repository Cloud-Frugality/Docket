import { diffWords } from 'diff'
import type { DocumentSection } from '@/lib/api/generated-documents'
import type { DocumentReview, Revision } from '@/lib/api/document-review'

// The review page's rules. The server checks them all again; these decide
// what the page offers. Pinned to _shared/document-review.ts by a test.

type SectionState = Pick<DocumentSection, 'editMode' | 'unlockedByDisplayName' | 'isIncluded'>

export function isUnlocked(s: Pick<SectionState, 'editMode' | 'unlockedByDisplayName'>): boolean {
  return s.editMode === 'locked' && s.unlockedByDisplayName !== null
}

/** Whether a person may type into the section. */
export function canEditByHand(s: Pick<SectionState, 'editMode' | 'unlockedByDisplayName'>): boolean {
  return s.editMode === 'open' || isUnlocked(s)
}

/** Whether the AI may rewrite the section. */
export function canEditWithAi(s: SectionState): boolean {
  return s.isIncluded && (s.editMode === 'open' || s.editMode === 'ai_only' || isUnlocked(s))
}

/** Why the draft can't be submitted yet; empty when it can. */
export function submitBlockers(review: Pick<DocumentReview, 'requests' | 'revisions'>): string[] {
  const waiting = review.requests.filter((r) => r.status === 'pending' || r.status === 'processing').length
  const open = review.revisions.filter((r) => r.status === 'proposed').length
  return [
    waiting > 0 && `${waiting === 1 ? '1 instruction has' : `${waiting} instructions have`} not been processed.`,
    open > 0 && `${open === 1 ? '1 proposed change needs' : `${open} proposed changes need`} accepting or rejecting.`,
  ].filter((m): m is string => !!m)
}

/** The section was changed after the AI was asked, so the proposal can't simply be accepted. */
export function isStale(revision: Pick<Revision, 'originalText'>, sectionText: string): boolean {
  return revision.originalText !== sectionText
}

export interface DiffPart {
  value: string
  added: boolean
  removed: boolean
}

/** A word-level diff from the original to the proposal. */
export function wordDiff(original: string, proposed: string): DiffPart[] {
  return diffWords(original, proposed).map((p) => ({ value: p.value, added: !!p.added, removed: !!p.removed }))
}
