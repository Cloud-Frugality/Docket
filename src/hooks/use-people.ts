import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deletePerson,
  invitePerson,
  listPeople,
  resetPersonMfa,
  setPersonDisabled,
  updatePerson,
  type InvitePersonInput,
  type UpdatePersonInput,
} from '@/lib/api/people'
import { mutationErrorToast } from '@/lib/mutation-error'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

const KEY = [QK.people]

// `enabled`: see useClients. Owner pickers only need the roster while open.
export function usePeople(enabled = true) {
  return useQuery({ queryKey: KEY, queryFn: listPeople, enabled })
}

// Roles change who holds what, so the roles drawer's counts move too.
const PEOPLE_KEYS = [KEY, [QK.accessRoleUsers]]

export function useInvitePerson() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: InvitePersonInput) => invitePerson(input),
    onSuccess: () => PEOPLE_KEYS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey })),
  })
}

export function useUpdatePerson() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdatePersonInput }) => updatePerson(id, input),
    onSuccess: () => PEOPLE_KEYS.forEach((queryKey) => queryClient.invalidateQueries({ queryKey })),
  })
}

export function useSetPersonDisabled() {
  return useInvalidatingMutation(
    PEOPLE_KEYS,
    ({ id, isDisabled }: { id: string; isDisabled: boolean }) => setPersonDisabled(id, isDisabled),
    'Unable to update the person.',
  )
}

export function useDeletePerson() {
  return useInvalidatingMutation(PEOPLE_KEYS, (id: string) => deletePerson(id), 'Unable to delete the person.')
}

export function useResetPersonMfa() {
  return useMutation({
    mutationFn: (personId: string) => resetPersonMfa(personId),
    onError: mutationErrorToast('Unable to reset the authenticator.'),
  })
}
