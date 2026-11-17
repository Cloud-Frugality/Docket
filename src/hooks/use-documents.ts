import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import {
  decideFile,
  getDocumentDashboard,
  getDocumentFacets,
  getFileApproval,
  getRetention,
  saveRetention,
  setFileHold,
  submitFile,
  getDocumentVersions,
  listDocumentRegister,
  purgeRecordDocument,
  restoreRecordDocument,
  updateRecordDocument,
  updateRegisterDocument,
  type RegisterFilters,
  type RegisterRecord,
} from '@/lib/api/documents'
import type { FunctionName } from '@/lib/api/invoke'
import type { DocumentMetadata } from '@/lib/document-types'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

// Every document change reaches the record's own list AND the Documents page.
const REGISTER_KEYS = [[QK.documents], [QK.documentFacets], [QK.documentVersions]] as const

/**
 * A record's file actions beyond upload and remove. `listKey` is the record's
 * own document list, refreshed alongside the page.
 */
export function useRecordDocumentActions(fn: FunctionName, listKey: readonly unknown[]) {
  const keys = [listKey, ...REGISTER_KEYS]
  const update = useInvalidatingMutation(
    keys,
    (input: { documentId: string; metadata: DocumentMetadata }) => updateRecordDocument(fn, input),
    'Unable to save the document details.',
  )
  const restore = useInvalidatingMutation(keys, (id: string) => restoreRecordDocument(fn, id), 'Unable to restore the document.')
  const purge = useInvalidatingMutation(keys, (id: string) => purgeRecordDocument(fn, id), 'Unable to delete the document.')
  return { update, restore, purge }
}

/** The Documents page's batches, filtered at the server and fetched as the
 *  page scrolls. */
export function useDocumentRegister(filters: RegisterFilters, batchSize: number) {
  return useInfiniteQuery({
    queryKey: [QK.documents, filters, batchSize],
    queryFn: ({ pageParam }) => listDocumentRegister(filters, pageParam, batchSize),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, p) => sum + p.documents.length, 0)
      return loaded < last.total && last.documents.length > 0 ? loaded : undefined
    },
  })
}

export function useDocumentFacets() {
  return useQuery({ queryKey: [QK.documentFacets], queryFn: getDocumentFacets })
}

export function useDocumentVersions(record: RegisterRecord | null, familyId: string | null) {
  return useQuery({
    queryKey: [QK.documentVersions, record, familyId],
    queryFn: () => getDocumentVersions(record as RegisterRecord, familyId as string),
    enabled: !!record && !!familyId,
  })
}

export function useUpdateRegisterDocument() {
  // The record's own list is refreshed too, so an open drawer never shows the
  // old details.
  return useInvalidatingMutation(
    [...REGISTER_KEYS, [QK.engagementDocuments], [QK.clientDocuments]],
    updateRegisterDocument,
    'Unable to save the document details.',
  )
}

export function useFileApproval(record: RegisterRecord, documentId: string) {
  return useQuery({ queryKey: [QK.fileApproval, record, documentId], queryFn: () => getFileApproval(record, documentId) })
}

/** Sending a file for approval, deciding it, and putting it on hold. */
export function useFileApprovalActions() {
  // A decision changes the file's lists, Home, and whether it can be removed.
  const keys = [...REGISTER_KEYS, [QK.fileApproval], [QK.documentDashboard], [QK.engagementDocuments], [QK.clientDocuments]]
  const submit = useInvalidatingMutation(keys, submitFile, 'Unable to send the file for approval.')
  const decide = useInvalidatingMutation(keys, decideFile, 'Unable to record the decision.')
  const hold = useInvalidatingMutation(keys, setFileHold, 'Unable to change the hold.')
  return { submit, decide, hold }
}

export function useDocumentDashboard() {
  return useQuery({ queryKey: [QK.documentDashboard], queryFn: getDocumentDashboard })
}

export function useRetention(enabled: boolean) {
  return useQuery({ queryKey: [QK.documentRetention], queryFn: getRetention, enabled })
}

export function useSaveRetention() {
  return useInvalidatingMutation([[QK.documentRetention]], saveRetention, 'Unable to save the retention periods.')
}
