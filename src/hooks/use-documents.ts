import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import {
  applyFolderTemplate,
  createDocumentFolder,
  getDocumentAccess,
  getDocumentHistory,
  getMoveTargets,
  setDocumentAccess,
  type AccessTarget,
  deleteDocumentFolder,
  disposeDocument,
  extendRetention,
  getBinTree,
  listDocumentDisposals,
  listAllDocumentFolders,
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
// The folders too, since the tree counts the files in each.
const REGISTER_KEYS = [[QK.documents], [QK.documentFacets], [QK.documentVersions], [QK.documentHistory], [QK.documentFolders]] as const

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
export function useDocumentRegister(filters: RegisterFilters, batchSize: number, enabled = true) {
  return useInfiniteQuery({
    enabled,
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

/** One file's history, asked for when its History section is on show. */
export function useDocumentHistory(record: RegisterRecord | null, familyId: string | null, enabled = true) {
  return useQuery({
    queryKey: [QK.documentHistory, record, familyId],
    queryFn: () => getDocumentHistory(record as RegisterRecord, familyId as string),
    enabled: enabled && !!record && !!familyId,
  })
}

/** Who may see one folder or file. */
export function useDocumentAccess(target: AccessTarget | null, enabled = true) {
  return useQuery({
    queryKey: [QK.documentAccess, target],
    queryFn: () => getDocumentAccess(target as AccessTarget),
    enabled: enabled && !!target,
  })
}

// Restricting something changes what every list shows.
export function useSetDocumentAccess() {
  return useInvalidatingMutation(
    [...REGISTER_KEYS, [QK.documentAccess], [QK.documentFolders], [QK.documentDashboard], [QK.engagementDocuments], [QK.clientDocuments]],
    setDocumentAccess,
    'Unable to save who can see this.',
  )
}

export function useApplyFolderTemplate() {
  return useInvalidatingMutation([[QK.documentFolders]], applyFolderTemplate, 'Unable to add the folders.')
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

/** Every folder on every record, asked for only while the tree is being searched. */
export function useAllDocumentFolders(enabled: boolean) {
  return useQuery({ queryKey: [QK.documentFolders, 'all'], queryFn: listAllDocumentFolders, enabled })
}

/** Keeping folders, and moving a file between them. */
export function useFolderActions() {
  const create = useInvalidatingMutation([[QK.documentFolders]], createDocumentFolder, 'Unable to create the folder.')
  const rename = useInvalidatingMutation([[QK.documentFolders]], renameDocumentFolder, 'Unable to rename the folder.')
  const remove = useInvalidatingMutation([[QK.documentFolders]], deleteDocumentFolder, 'Unable to delete the folder.')
  // A file that changes record leaves one list for another and loses its approval.
  const move = useInvalidatingMutation(
    [...REGISTER_KEYS, [QK.fileApproval], [QK.documentDashboard], [QK.engagementDocuments], [QK.clientDocuments]],
    moveDocument,
    'Unable to move the document.',
  )
  return { create, rename, remove, move }
}

/** The recycle bin's tree. Under the documents key, so it follows every change to a file. */
export function useBinTree() {
  return useQuery({ queryKey: [QK.documents, 'bin-tree'], queryFn: getBinTree })
}

/** Where the caller may move a file to. Asked for each time the popup opens. */
export function useMoveTargets(enabled: boolean) {
  return useQuery({ queryKey: [QK.moveTargets], queryFn: getMoveTargets, enabled, staleTime: 0 })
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

/** The disposal record's batches, fetched as the page scrolls. */
export function useDocumentDisposals(search: string, batchSize: number) {
  return useInfiniteQuery({
    queryKey: [QK.documentDisposals, search, batchSize],
    queryFn: ({ pageParam }) => listDocumentDisposals(search, pageParam, batchSize),
    initialPageParam: 0,
    placeholderData: keepPreviousData,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, p) => sum + p.disposals.length, 0)
      return loaded < last.total && last.disposals.length > 0 ? loaded : undefined
    },
  })
}

/** What a review at the end of retention ends in: the file destroyed, or kept longer. */
export function useRetentionActions() {
  const keys = [...REGISTER_KEYS, [QK.documentDisposals], [QK.fileApproval], [QK.documentDashboard], [QK.engagementDocuments], [QK.clientDocuments]]
  const dispose = useInvalidatingMutation(keys, disposeDocument, 'Unable to dispose of the document.')
  const extend = useInvalidatingMutation(keys, extendRetention, 'Unable to extend the retention.')
  return { dispose, extend }
}

export function useDocumentDashboard() {
  return useQuery({ queryKey: [QK.documentDashboard], queryFn: getDocumentDashboard })
}

