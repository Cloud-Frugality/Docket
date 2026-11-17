import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createEngagement,
  deleteEngagement,
  deleteEngagementDocument,
  getEngagementDocuments,
  listEngagements,
  updateEngagement,
  uploadEngagementDocument,
  type CreateEngagementInput,
} from '@/lib/api/engagements'
import { mutationErrorToast } from '@/lib/mutation-error'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

export function useEngagements(clientId: string | null) {
  return useQuery({
    queryKey: [QK.engagements, clientId],
    queryFn: () => listEngagements(clientId as string),
    enabled: !!clientId,
  })
}

// Every client's engagements, for the All Engagements page. Under the same root
// as the per-client lists, so the mutations below keep both views current.
export function useAllEngagements(enabled = true) {
  return useQuery({
    queryKey: [QK.engagements, 'all'],
    queryFn: () => listEngagements(null),
    enabled,
  })
}

// The mutations refresh the whole engagements root, not one client's list,
// because the All Engagements page lists the same rows under its own key.
export function useCreateEngagement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateEngagementInput) => createEngagement(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QK.engagements] }),
  })
}

export function useUpdateEngagement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CreateEngagementInput }) => updateEngagement(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QK.engagements] }),
  })
}


export function useDeleteEngagement() {
  return useInvalidatingMutation(
    [[QK.clients], [QK.engagements]],
    (id: string) => deleteEngagement(id),
    'Unable to delete the engagement.',
  )
}

// Keyed by engagement so a drawer only fetches the one it is showing.
export function useEngagementDocuments(engagementId: string | null) {
  return useQuery({
    queryKey: [QK.engagementDocuments, engagementId],
    queryFn: () => getEngagementDocuments(engagementId as string),
    enabled: !!engagementId,
  })
}

export function useUploadEngagementDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: uploadEngagementDocument,
    onSuccess: (_data, { engagementId }) =>
      // The Documents page lists this file too.
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [QK.engagementDocuments, engagementId] }),
        queryClient.invalidateQueries({ queryKey: [QK.documents] }),
        queryClient.invalidateQueries({ queryKey: [QK.documentFacets] }),
      ]),
    onError: mutationErrorToast('Unable to attach the document.'),
  })
}

export function useDeleteEngagementDocument(engagementId: string | null) {
  return useInvalidatingMutation(
    [[QK.engagementDocuments, engagementId], [QK.documents], [QK.documentFacets]],
    (documentId: string) => deleteEngagementDocument(documentId),
    'Unable to remove the document.',
  )
}
