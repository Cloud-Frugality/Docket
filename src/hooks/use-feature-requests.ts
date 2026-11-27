import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFeatureRequest,
  getFeatureRequestDocuments,
  uploadFeatureRequestDocument,
  type CreateFeatureRequestInput,
} from '@/lib/api/feature-requests'
import { mutationErrorToast } from '@/lib/mutation-error'
import { QK } from '@/lib/query-keys'

export function useCreateFeatureRequest() {
  return useMutation({
    mutationFn: (input: CreateFeatureRequestInput) => createFeatureRequest(input),
  })
}

// A request's attachments, keyed by request.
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
