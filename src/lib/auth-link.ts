// Spots arrivals through an emailed invite or reset link, which must set a
// password before anything else, even the MFA gate. The link's type comes
// either from the URL hash or from /auth/confirm. The hash is read at module
// load, before supabase-js clears it.

export const PASSWORD_SETUP_DONE_KEY = 'stencil-password-setup-done'

/** Set by /auth/confirm to the link's type, because those links leave nothing
 *  in the URL hash for the MFA gate to see. Cleared once the session passes
 *  the MFA gate. Essential, not a preference. */
export const AUTH_LINK_PENDING_KEY = 'stencil-auth-link-pending'

export type AuthLinkType = 'recovery' | 'invite'

const hash = typeof window !== 'undefined' ? window.location.hash : ''
const hashType = /[#&]type=(invite|recovery)/.exec(hash)?.[1] as AuthLinkType | undefined
export const CAME_FROM_AUTH_LINK = hashType !== undefined

/** Which kind of emailed link this tab arrived through, or null for a plain
 *  sign-in. */
export function authLinkType(): AuthLinkType | null {
  if (hashType) return hashType
  try {
    const stored = sessionStorage.getItem(AUTH_LINK_PENDING_KEY)
    return stored === 'recovery' || stored === 'invite' ? stored : null
  } catch {
    return null
  }
}

/** Whether this tab arrived through an invite or reset link and has not got
 *  through the MFA gate yet. */
export function authLinkPending(): boolean {
  return authLinkType() !== null
}

// The steps each flow walks through, shown as the wizards' trail.
export const SIGN_IN_STEPS = ['Sign In', 'Authenticator'] as const
export const RESET_STEPS = ['Request Code', 'Enter Code', 'New Password', 'Authenticator'] as const
export const INVITE_STEPS = ['Accept Invitation', 'Set Password', 'Authenticator'] as const

// A fresh invite/recovery arrival must go through set-password again, so clear
// any stale "done" flag left in this tab by an earlier flow.
if (CAME_FROM_AUTH_LINK && typeof window !== 'undefined') {
  window.sessionStorage.removeItem(PASSWORD_SETUP_DONE_KEY)
}
