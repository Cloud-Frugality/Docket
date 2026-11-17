import { useQuery } from '@tanstack/react-query'
import {
  acceptRevision,
  addRevisionRequest,
  decideApproval,
  decideUnlock,
  deleteRevisionRequest,
  editRevision,
  editSection,
  getDocumentReview,
  processRevisionRequests,
  regenerateRevision,
  rejectRevision,
  requestUnlock,
  retryRevisionRequest,
  setSectionIncluded,
  submitDocument,
} from '@/lib/api/document-review'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

export function useDocumentReview(documentId: string | undefined) {
  return useQuery({
    queryKey: [QK.documentReview, documentId],
    queryFn: () => getDocumentReview(documentId!),
    enabled: !!documentId,
  })
}

// Every review change can touch the sections, the review state and the list
// card, so they all refresh together.
const KEYS = [[QK.documentReview], [QK.generatedDocument], [QK.generatedDocuments]] as const

export const useAddRevisionRequest = () =>
  useInvalidatingMutation(KEYS, addRevisionRequest, 'Unable to add that instruction.')
export const useDeleteRevisionRequest = () =>
  useInvalidatingMutation(KEYS, deleteRevisionRequest, 'Unable to remove that instruction.')
export const useRetryRevisionRequest = () =>
  useInvalidatingMutation(KEYS, retryRevisionRequest, 'Unable to retry that instruction.')
export const useProcessRevisionRequests = () =>
  useInvalidatingMutation(KEYS, processRevisionRequests, 'Unable to process the instructions.')
export const useAcceptRevision = () => useInvalidatingMutation(KEYS, acceptRevision, 'Unable to accept that change.')
export const useRejectRevision = () => useInvalidatingMutation(KEYS, rejectRevision, 'Unable to reject that change.')
export const useEditRevision = () =>
  useInvalidatingMutation(KEYS, (v: { revisionId: string; text: string }) => editRevision(v.revisionId, v.text), 'Unable to save that change.')
export const useRegenerateRevision = () =>
  useInvalidatingMutation(KEYS, (v: { revisionId: string; note: string }) => regenerateRevision(v.revisionId, v.note), 'Unable to regenerate that change.')
export const useEditSection = () =>
  useInvalidatingMutation(
    KEYS,
    (v: { sectionId: string; text: string; expectedText: string }) => editSection(v.sectionId, v.text, v.expectedText),
    'Unable to save that section.',
  )
export const useSetSectionIncluded = () =>
  useInvalidatingMutation(KEYS, (v: { sectionId: string; included: boolean }) => setSectionIncluded(v.sectionId, v.included), 'Unable to change that section.')
export const useRequestUnlock = () =>
  useInvalidatingMutation(KEYS, (v: { sectionId: string; reason: string }) => requestUnlock(v.sectionId, v.reason), 'Unable to request the unlock.')
export const useDecideUnlock = () =>
  useInvalidatingMutation(KEYS, (v: { requestId: string; approve: boolean }) => decideUnlock(v.requestId, v.approve), 'Unable to decide that request.')
export const useDecideApproval = () => useInvalidatingMutation(KEYS, decideApproval, 'Unable to record that decision.')
export const useSubmitDocument = () => useInvalidatingMutation(KEYS, submitDocument, 'Unable to submit the document.')
