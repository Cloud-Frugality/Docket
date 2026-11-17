import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { BUTTON_SAVE } from '@/lib/ui-classes'
import { supabase } from '@/lib/supabase'
import { AUTH_LINK_PENDING_KEY, INVITE_STEPS, PASSWORD_SETUP_DONE_KEY } from '@/lib/auth-link'
import { AuthShell } from '@/components/auth/auth-shell'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

// Where invite emails land. The email carries the token hash, and nothing is
// spent until the person presses Continue, because corporate mail scanners
// open every link and would use up a one-time token first.

type LinkType = 'recovery' | 'invite'

const COPY: Record<LinkType, { title: string; body: string; expired: string }> = {
  recovery: {
    title: 'Reset Password',
    body: 'Continue to choose a new password for your account.',
    expired: 'This reset link has already been used or has expired. Request a new one and use the newest email.',
  },
  invite: {
    title: 'Accept Invitation',
    body: 'Continue to set the password for your new account.',
    expired: 'This invitation has already been used or has expired. Ask your administrator to send a new one.',
  },
}

export default function AuthConfirmRoute() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const tokenHash = params.get('token_hash') ?? ''
  const type: LinkType = params.get('type') === 'invite' ? 'invite' : 'recovery'
  const [working, setWorking] = useState(false)
  const [failed, setFailed] = useState(!tokenHash)
  const copy = COPY[type]

  async function onContinue() {
    setWorking(true)
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
    setWorking(false)
    if (error) {
      setFailed(true)
      return
    }
    // The session now exists. Set-password has to run before the MFA gate.
    try {
      sessionStorage.removeItem(PASSWORD_SETUP_DONE_KEY)
      sessionStorage.setItem(AUTH_LINK_PENDING_KEY, type)
    } catch {
      // Blocked storage: set-password is still where we go next.
    }
    navigate('/set-password', { replace: true })
  }

  return (
    <AuthShell
      title={copy.title}
      // Resets arrive as a typed code, so a reset link here is an old email
      // and has no place in the code's trail.
      step={type === 'invite' ? { steps: INVITE_STEPS, current: 0 } : undefined}
      footer={
        failed ? (
          <Button
            type="button"
            className={BUTTON_SAVE}
            onClick={() => navigate(type === 'recovery' ? '/forgot-password' : '/sign-in', { replace: true })}
          >
            {type === 'recovery' ? 'Request a New Link' : 'Back to Sign In'}
          </Button>
        ) : (
          <Button type="button" className={BUTTON_SAVE} disabled={working} onClick={onContinue}>
            {working ? <Spinner className="size-4" /> : 'Continue'}
          </Button>
        )
      }
    >
      <p className="text-body text-foreground">{failed ? copy.expired : copy.body}</p>
    </AuthShell>
  )
}
