import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createClient,
  deleteClient,
  deleteClientDocument,
  getClientDocuments,
  listClients,
  setClientArchived,
  listClientEntities,
  saveClientEntity,
  updateClient,
  uploadClientDocument,
  type CreateClientInput,
} from '@/lib/api/clients'
import { mutationErrorToast } from '@/lib/mutation-error'
import { QK } from '@/lib/query-keys'
import type { LegalEntityInput } from '@/types/entities'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

const KEY = [QK.clients]

// `enabled` lets a surface that only sometimes needs the list hold the request
// back until it does.
export function useClients(enabled = true) {
  return useQuery({ queryKey: KEY, queryFn: listClients, enabled })
}

export function useCreateClient() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateClientInput) => createClient(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUpdateClient() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CreateClientInput }) => updateClient(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

export function useSetClientArchived() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => setClientArchived(id, archived),
    // An archived client's engagements leave the lists with it, and its files
    // show dimmed on the Documents page.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY })
      queryClient.invalidateQueries({ queryKey: [QK.engagements] })
      queryClient.invalidateQueries({ queryKey: [QK.documents] })
    },
    onError: mutationErrorToast('Unable to update the client.'),
  })
}

export function useDeleteClient() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteClient(id),
    // Deleting takes the client's engagements with it.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY })
      queryClient.invalidateQueries({ queryKey: [QK.engagements] })
    },
    onError: mutationErrorToast('Unable to delete the client.'),
  })
}

// Keyed by client so a drawer only fetches the one it is showing.
export function useClientDocuments(clientId: string | null) {
  return useQuery({
    queryKey: [QK.clientDocuments, clientId],
    queryFn: () => getClientDocuments(clientId as string),
    enabled: !!clientId,
  })
}

export function useUploadClientDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: uploadClientDocument,
    // The Documents page lists this file too.
    onSuccess: (_data, { clientId }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [QK.clientDocuments, clientId] }),
        queryClient.invalidateQueries({ queryKey: [QK.documents] }),
        queryClient.invalidateQueries({ queryKey: [QK.documentFacets] }),
      ]),
    onError: mutationErrorToast('Unable to attach the document.'),
  })
}

export function useDeleteClientDocument(clientId: string | null) {
  return useInvalidatingMutation(
    [[QK.clientDocuments, clientId], [QK.documents], [QK.documentFacets]],
    (documentId: string) => deleteClientDocument(documentId),
    'Unable to remove the document.',
  )
}

/** One client's legal entities, for its drawer and the engagement form. */
export function useClientEntities(clientId: string | null) {
  return useQuery({
    queryKey: [QK.clientEntities, clientId],
    queryFn: () => listClientEntities(clientId!),
    enabled: !!clientId,
  })
}

// No toast: the drawer shows the failure in place. Engagement cards show the
// client's entity name, so they refresh too.
export function useSaveClientEntity() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ clientId, input }: { clientId: string; input: LegalEntityInput }) => saveClientEntity(clientId, input),
    onSuccess: () =>
      Promise.all([[QK.clientEntities], [QK.engagements]].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}
