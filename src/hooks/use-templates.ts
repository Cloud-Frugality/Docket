import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createTemplate,
  deleteTemplate,
  getPublishPreview,
  getTemplate,
  listDocumentCategories,
  listTemplates,
  listTemplateVersions,
  publishTemplate,
  deleteDocumentCategory,
  saveDocumentCategory,
  saveTemplateDraft,
  setTemplateArchived,
  replaceTemplateFile,
  updateTemplateDetails,
  type CreateTemplateInput,
  type SaveDraftInput,
  type TemplateDetailsInput,
} from '@/lib/api/templates'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

// Every template change can move the list, the open draft, its publish
// preview and its versions.
const TEMPLATE_KEYS = [[QK.templates], [QK.templateDetail], [QK.templatePublishPreview], [QK.templateVersions]] as const

export function useTemplates(enabled = true) {
  return useQuery({ queryKey: [QK.templates], queryFn: listTemplates, enabled })
}

export function useTemplate(templateId: string | null) {
  return useQuery({
    queryKey: [QK.templateDetail, templateId],
    queryFn: () => getTemplate(templateId!),
    enabled: !!templateId,
  })
}

/** Read only while the publish confirmation is open, so it is always fresh. */
export function usePublishPreview(templateId: string | null) {
  return useQuery({
    queryKey: [QK.templatePublishPreview, templateId],
    queryFn: () => getPublishPreview(templateId!),
    enabled: !!templateId,
    staleTime: 0,
  })
}

export function useTemplateVersions(templateId: string | null) {
  return useQuery({
    queryKey: [QK.templateVersions, templateId],
    queryFn: () => listTemplateVersions(templateId!),
    enabled: !!templateId,
  })
}

export function useDocumentCategories(enabled = true) {
  return useQuery({ queryKey: [QK.documentCategories], queryFn: listDocumentCategories, enabled })
}

function useTemplateMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all(TEMPLATE_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

// These are fired from drawers and the editor, which show failures in place.
export function useCreateTemplate() {
  return useTemplateMutation((input: CreateTemplateInput) => createTemplate(input))
}

export function useReplaceTemplateFile() {
  return useTemplateMutation(({ templateId, path, fileName }: { templateId: string; path: string; fileName: string }) =>
    replaceTemplateFile(templateId, path, fileName),
  )
}

export function useUpdateTemplateDetails() {
  return useTemplateMutation(({ templateId, input }: { templateId: string; input: TemplateDetailsInput }) =>
    updateTemplateDetails(templateId, input),
  )
}

export function useSaveTemplateDraft() {
  return useTemplateMutation(({ templateId, input }: { templateId: string; input: SaveDraftInput }) =>
    saveTemplateDraft(templateId, input),
  )
}

export function usePublishTemplate() {
  return useTemplateMutation((templateId: string) => publishTemplate(templateId))
}

// Fired from card buttons and confirmations with nothing open to catch them.
export function useSetTemplateArchived() {
  return useInvalidatingMutation(
    TEMPLATE_KEYS,
    ({ id, archived }: { id: string; archived: boolean }) => setTemplateArchived(id, archived),
    'Unable to change that template.',
  )
}

export function useDeleteTemplate() {
  return useInvalidatingMutation(TEMPLATE_KEYS, (id: string) => deleteTemplate(id), 'Unable to delete that template.')
}

export function useDeleteDocumentCategory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteDocumentCategory,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QK.documentCategories] }),
  })
}

export function useSaveDocumentCategory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: saveDocumentCategory,
    // A rename shows on every template card of that category.
    onSuccess: () =>
      Promise.all([[QK.documentCategories], [QK.templates]].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}
