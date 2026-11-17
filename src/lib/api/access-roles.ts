import { invokeMutation, invokeQuery } from '@/lib/api/invoke'

const FN = 'access_role_administration' as const

// Levels are 0 None, 1 Own, 2 All. Write covers create and update.
export interface AccessPermission {
  entity: string
  readLevel: number
  writeLevel: number
  deleteLevel: number
}

export interface AccessRole {
  id: string
  name: string
  /** The built-in Administrator, which can't be changed, disabled or deleted. */
  isSystem: boolean
  /** A disabled role grants nothing while off, without losing its assignments. */
  enabled: boolean
  /** Where members land after sign-in; null means the app default. Always a
   *  page the role can read. */
  landingPath: string | null
  createdAt: string
  permissions: AccessPermission[]
}

/** Who holds which roles: the roles drawer counts users per role from it. */
export interface AccessRoleUser {
  userId: string
  roleIds: string[]
}

export interface AccessRoleInput {
  name: string
  enabled: boolean
  /** A page path the role can read, or null for the app default. */
  landingPath: string | null
  permissions: AccessPermission[]
}

export function listAccessRoles() {
  return invokeQuery<{ roles: AccessRole[] }>(FN).then((r) => r.roles)
}

export function listAccessRoleUsers() {
  return invokeQuery<{ users: AccessRoleUser[] }>(FN, { resource: 'users' }).then((r) => r.users)
}

/** The caller's own permissions, the highest level across their enabled roles,
 *  and their landing page. Any signed-in user can read it, since it drives the
 *  nav and the landing redirect. */
interface MyAccess {
  permissions: AccessPermission[]
  landingPath: string | null
}

export function getMyAccess() {
  return invokeQuery<MyAccess>(FN, { resource: 'me' })
}

export function createAccessRole(input: AccessRoleInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create', input)
}

export function updateAccessRole(id: string, input: AccessRoleInput) {
  return invokeMutation<{ message: string }>(FN, 'update', { id, ...input })
}

export function deleteAccessRole(id: string) {
  return invokeMutation<{ message: string }>(FN, 'delete', { id })
}

/** Takes `disabled` to match the other set*Disabled calls, though the server
 *  action is `set_enabled`. */
export function setAccessRoleDisabled(id: string, disabled: boolean) {
  return invokeMutation<{ message: string }>(FN, 'set_enabled', { id, enabled: !disabled })
}

// Per-user account calls live in people.ts, since a person and their login are
// one thing.
