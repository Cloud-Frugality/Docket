import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFeatureRequest,
  getFeatureRequestDocuments,
  listFeatureRequests,
  setFeatureRequestStatus,
  unvoteFeatureRequest,
  uploadFeatureRequestDocument,
  voteFeatureRequest,
  type CreateFeatureRequestInput,
} from '@/lib/api/feature-requests'
import { mutationErrorToast } from '@/lib/mutation-error'
import { QK } from '@/lib/query-keys'

const FEATURE_REQUESTS_KEY = [QK.featureRequests] as const

export function useFeatureRequests(status?: string, enabled = true) {
  return useQuery({
    queryKey: [...FEATURE_REQUESTS_KEY, status ?? 'all'],
    queryFn: () => listFeatureRequests(status),
    enabled,
  })
}

export function useCreateFeatureRequest() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateFeatureRequestInput) => createFeatureRequest(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: FEATURE_REQUESTS_KEY }),
  })
}

export function useVoteFeatureRequest() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, voted }: { id: string; voted: boolean }) =>
      voted ? unvoteFeatureRequest(id) : voteFeatureRequest(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: FEATURE_REQUESTS_KEY }),
  })
}

export function useSetFeatureRequestStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => setFeatureRequestStatus(id, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: FEATURE_REQUESTS_KEY }),
  })
}

// A request's attachments, keyed by request; read-only on the Roadmap.
export function useFeatureRequestDocuments(featureRequestId: string | null) {
  return useQuery({
    queryKey: [QK.featureRequestDocuments, featureRequestId],
    queryFn: () => getFeatureRequestDocuments(featureRequestId as string),
    enabled: !!featureRequestId,
  })
}

export function useUploadFeatureRequestDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: uploadFeatureRequestDocument,
    onSuccess: (_data, { featureRequestId }) =>
      queryClient.invalidateQueries({ queryKey: [QK.featureRequestDocuments, featureRequestId] }),
    onError: mutationErrorToast('Unable to attach the document.'),
  })
}
