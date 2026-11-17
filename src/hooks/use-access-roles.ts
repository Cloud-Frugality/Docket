import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createAccessRole,
  deleteAccessRole,
  listAccessRoleUsers,
  listAccessRoles,
  setAccessRoleDisabled,
  updateAccessRole,
  type AccessRoleInput,
} from '@/lib/api/access-roles'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

const ACCESS_ROLES_KEY = [QK.accessRoles] as const
const ACCESS_ROLE_USERS_KEY = [QK.accessRoleUsers] as const
// The caller's own permissions. Role changes can change what the caller may do,
// so every mutation here refreshes them and the can() gates stay current.
const MY_ACCESS_KEY = [QK.myAccess] as const

// `enabled` lets surfaces that only sometimes may read roles (the person
// drawer's account section, gated on Users & Access Roles write) hold the
// request back instead of collecting a 403.
export function useAccessRoles(enabled = true) {
  return useQuery({ queryKey: ACCESS_ROLES_KEY, queryFn: listAccessRoles, enabled })
}

export function useAccessRoleUsers(enabled = true) {
  return useQuery({ queryKey: ACCESS_ROLE_USERS_KEY, queryFn: listAccessRoleUsers, enabled })
}

export function useCreateAccessRole() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AccessRoleInput) => createAccessRole(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ACCESS_ROLES_KEY })
      queryClient.invalidateQueries({ queryKey: MY_ACCESS_KEY })
    },
  })
}

export function useUpdateAccessRole() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: AccessRoleInput }) => updateAccessRole(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ACCESS_ROLES_KEY })
      queryClient.invalidateQueries({ queryKey: MY_ACCESS_KEY })
    },
  })
}

export function useDeleteAccessRole() {
  return useInvalidatingMutation(
    [ACCESS_ROLES_KEY, MY_ACCESS_KEY],
    (id: string) => deleteAccessRole(id),
    // Fired from the page with no dialog to show the error, so the hook toasts.
    'Unable to delete that role.',
  )
}

export function useSetAccessRoleDisabled() {
  return useInvalidatingMutation(
    [ACCESS_ROLES_KEY, MY_ACCESS_KEY],
    ({ id, disabled }: { id: string; disabled: boolean }) => setAccessRoleDisabled(id, disabled),
    'Unable to change that role.',
  )
}

