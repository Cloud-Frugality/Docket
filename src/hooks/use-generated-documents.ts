import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createDocument,
  deleteDraft,
  getDocumentDashboard,
  getGeneratedDocument,
  getGeneratedDocumentFacets,
  getGenerationForm,
  listGeneratedDocuments,
  listGenerationTemplates,
  type CreateDocumentInput,
  type GeneratedDocumentFilters,
} from '@/lib/api/generated-documents'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

/** Generated documents in batches, filtered at the server, fetched as the page scrolls. */
export function useGeneratedDocuments(filters: GeneratedDocumentFilters, batchSize: number, enabled = true) {
  return useInfiniteQuery({
    queryKey: [QK.generatedDocuments, filters, batchSize],
    queryFn: ({ pageParam }) => listGeneratedDocuments(filters, pageParam, batchSize),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, p) => sum + p.documents.length, 0)
      return loaded < last.total && last.documents.length > 0 ? loaded : undefined
    },
    enabled,
  })
}

/** The Documents filters' options. Under the list's key so they refresh with it. */
export function useGeneratedDocumentFacets(enabled = true) {
  return useQuery({ queryKey: [QK.generatedDocuments, 'facets'], queryFn: getGeneratedDocumentFacets, enabled })
}

/** The Home dashboard, with the current team's latest documents. */
export function useDocumentDashboard(teamId: string | null, enabled = true) {
  return useQuery({ queryKey: [QK.generatedDocuments, 'dashboard', teamId], queryFn: () => getDocumentDashboard(teamId), enabled })
}

export function useGeneratedDocument(documentId: string | undefined) {
  return useQuery({
    queryKey: [QK.generatedDocument, documentId],
    queryFn: () => getGeneratedDocument(documentId!),
    enabled: !!documentId,
  })
}

export function useGenerationTemplates(teamId: string | null, engagementTypeId: string | null) {
  return useQuery({
    queryKey: [QK.generationTemplates, teamId, engagementTypeId],
    queryFn: () => listGenerationTemplates(teamId!, engagementTypeId),
    enabled: !!teamId,
  })
}

export function useGenerationForm(templateId: string | null) {
  return useQuery({
    queryKey: [QK.generationForm, templateId],
    queryFn: () => getGenerationForm(templateId!),
    enabled: !!templateId,
  })
}

// Fired from the drawer, which shows a failure in place.
export function useCreateDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateDocumentInput) => createDocument(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QK.generatedDocuments] }),
  })
}

export function useDeleteDraft() {
  return useInvalidatingMutation(
    [[QK.generatedDocuments], [QK.generatedDocument]],
    (documentId: string) => deleteDraft(documentId),
    'Unable to delete that draft.',
  )
}
