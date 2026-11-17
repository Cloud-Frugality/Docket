import { invokeMutation, invokeQuery } from '@/lib/api/invoke'
import type { Person } from '@/types/entities'

const FN = 'people_administration' as const

export function listPeople() {
  return invokeQuery<{ people: Person[] }>(FN).then((r) => r.people)
}

export interface InvitePersonInput extends PersonDetailsInput {
  firstName: string
  lastName: string
  /** Where the invite goes; never changed after. */
  email: string
  /** The login's access roles, at least one. */
  roleIds: string[]
  /** Optional yyyy-MM-dd after which the login is disabled. */
  expiresAt?: string | null
}

/** The working details. Any Users write sends these; signing
 *  authority needs Users & Access Roles write. Absent keys stay as they are. */
export interface PersonDetailsInput {
  phone?: string
  countryCode?: string
  employingEntityId?: string | null
  delegateId?: string | null
  canSign?: boolean
  signingLimit?: number | null
}

/** Invite someone: GoTrue mails the link and the profile is created with it. */
export function invitePerson(input: InvitePersonInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create', input)
}

export interface UpdatePersonInput extends PersonDetailsInput {
  firstName: string
  lastName: string
  /** Needs Users & Access Roles write; absent leaves them untouched. */
  roleIds?: string[]
  expiresAt?: string | null
}

export function updatePerson(personId: string, input: UpdatePersonInput) {
  return invokeMutation<{ message: string }>(FN, 'update', { personId, ...input })
}

export function setPersonDisabled(personId: string, isDisabled: boolean) {
  return invokeMutation<{ message: string }>(FN, 'set_disabled', { personId, isDisabled })
}

export function deletePerson(personId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete', { personId })
}

/** Clear every enrolled authenticator so the person re-registers on next
 *  sign-in: the lost-device recovery. */
export function resetPersonMfa(personId: string) {
  return invokeMutation<{ message: string }>(FN, 'reset_mfa', { personId })
}
