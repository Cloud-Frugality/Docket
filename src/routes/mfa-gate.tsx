import { useCallback, useEffect, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { Navigate, Outlet } from 'react-router'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/auth-context'
import {
  AUTH_LINK_PENDING_KEY,
  INVITE_STEPS,
  PASSWORD_SETUP_DONE_KEY,
  RESET_STEPS,
  SIGN_IN_STEPS,
  authLinkPending,
  authLinkType,
} from '@/lib/auth-link'
import { MfaEnroll } from '@/components/mfa/mfa-enroll'
import { MfaChallenge } from '@/components/mfa/mfa-challenge'
import { ScreenLoading } from '@/components/shared/page-loading'

// How long to wait before asking GoTrue again after a failed assurance check.
const RETRY_MS = 1500

type GateState = 'loading' | 'enroll' | 'challenge' | 'ok'

// Mandatory MFA gate wrapping the authenticated app: every user must reach AAL2.
// If they have no authenticator, they register one; if they have one but signed
// in with only a password (AAL1), they pass the code challenge. The app renders
// once the session is AAL2.
export function MfaGate() {
  const { signOut } = useAuth()
  const [state, setState] = useState<GateState>('loading')

  const check = useCallback(async () => {
    try {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal?.currentLevel === 'aal2') {
        // Through the gate: an emailed link's flow is finished.
        try {
          sessionStorage.removeItem(AUTH_LINK_PENDING_KEY)
        } catch {
          // Nothing to clear in blocked storage.
        }
        setState('ok')
        return
      }
      const { data: factors } = await supabase.auth.mfa.listFactors()
      const hasVerified = (factors?.totp ?? []).some((f) => f.status === 'verified')
      setState(hasVerified ? 'challenge' : 'enroll')
    } catch {
      // A failure here is usually a GoTrue blip, so keep the spinner and ask
      // again. Opening the app would only meet a 403 on every call.
      setTimeout(() => void check(), RETRY_MS)
    }
  }, [])

  useEffect(() => {
    void check()
  }, [check])

  async function handleSignOut() {
    try {
      await signOut()
    } catch {
      notifyError('Unable to sign out. Please try again.')
    }
  }

  // Invite / password-recovery arrivals must set a password first, before the
  // MFA gate. set-password lives outside this gate; the DONE flag it writes stops
  // this bouncing once the password is saved (then MFA enrol/challenge proceeds).
  if (authLinkPending() && !sessionStorage.getItem(PASSWORD_SETUP_DONE_KEY)) {
    return <Navigate to="/set-password" replace />
  }

  if (state === 'loading') return <ScreenLoading />
  // Where the authenticator step sits in the flow that led here.
  const flow = authLinkType()
  const step =
    flow === 'invite'
      ? { steps: INVITE_STEPS, current: 2 }
      : flow === 'recovery'
        ? { steps: RESET_STEPS, current: 3 }
        : { steps: SIGN_IN_STEPS, current: 1 }
  if (state === 'enroll') return <MfaEnroll step={step} onEnrolled={check} onSignOut={handleSignOut} />
  if (state === 'challenge') return <MfaChallenge step={step} onVerified={check} onSignOut={handleSignOut} />
  return <Outlet />
}
