import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import {
  createDocumentFolder,
  deleteDocumentFolder,
  listDocumentFolders,
  moveDocument,
  renameDocumentFolder,
  decideFile,
  getDocumentDashboard,
  getDocumentFacets,
  getFileApproval,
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
import { deleteClientDocument } from '@/lib/api/clients'
import { deleteEngagementDocument } from '@/lib/api/engagements'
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
    // The last list stays up while the next one loads, so the page (and a
    // column's open filter) isn't swapped for a spinner on every change.
    placeholderData: keepPreviousData,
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

/** Removing a file from the Documents page. It archives, as it does on the record. */
export function useRemoveRegisterDocument() {
  return useInvalidatingMutation(
    [...REGISTER_KEYS, [QK.engagementDocuments], [QK.clientDocuments], [QK.documentDashboard]],
    (doc: { record: RegisterRecord; id: string }) =>
      doc.record === 'client' ? deleteClientDocument(doc.id) : deleteEngagementDocument(doc.id),
    'Unable to remove the document.',
  )
}

/** The recycle bin's two actions, sent to the function of the record the file is on. */
export function useBinActions() {
  const keys = [...REGISTER_KEYS, [QK.engagementDocuments], [QK.clientDocuments], [QK.documentDashboard]]
  const fnOf = (record: RegisterRecord) => (record === 'client' ? 'client_administration' : 'engagement_administration')
  const restore = useInvalidatingMutation(
    keys,
    (doc: { record: RegisterRecord; id: string }) => restoreRecordDocument(fnOf(doc.record), doc.id),
    'Unable to restore the document.',
  )
  const purge = useInvalidatingMutation(
    keys,
    (doc: { record: RegisterRecord; id: string }) => purgeRecordDocument(fnOf(doc.record), doc.id),
    'Unable to delete the document.',
  )
  return { restore, purge }
}

/** The folders on one client or engagement. */
export function useDocumentFolders(record: RegisterRecord | null, recordId: string | null, enabled = true) {
  return useQuery({
    queryKey: [QK.documentFolders, record, recordId],
    queryFn: () => listDocumentFolders(record as RegisterRecord, recordId as string),
    enabled: enabled && !!record && !!recordId,
  })
}

/** Keeping folders, and moving a file between them. */
export function useFolderActions() {
  const create = useInvalidatingMutation([[QK.documentFolders]], createDocumentFolder, 'Unable to create the folder.')
  const rename = useInvalidatingMutation([[QK.documentFolders]], renameDocumentFolder, 'Unable to rename the folder.')
  const remove = useInvalidatingMutation([[QK.documentFolders]], deleteDocumentFolder, 'Unable to delete the folder.')
  const move = useInvalidatingMutation([[QK.documents]], moveDocument, 'Unable to move the document.')
  return { create, rename, remove, move }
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

