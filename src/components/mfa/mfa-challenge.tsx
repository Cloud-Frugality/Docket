import { useState, type FormEvent } from 'react'
import { notifyError } from '@/lib/notify'
import { supabase } from '@/lib/supabase'
import { BUTTON_CANCEL, BUTTON_SAVE } from '@/lib/ui-classes'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/shared/required-mark'
import { Spinner } from '@/components/ui/spinner'
import { CodeInput, MfaCard } from '@/components/mfa/mfa-card'
import { AlertBanner } from '@/components/shared/alert-banner'
import type { AuthStep } from '@/components/auth/auth-shell'

// The login challenge: a user who signed in with their password (AAL1) but has
// a registered authenticator enters a code to reach AAL2 before the app opens.
// Also reused on the password-reset path, where a recovery session must reach
// AAL2 before Supabase will accept the new password (hence the wording props).
export function MfaChallenge({
  onVerified,
  onSignOut,
  title = 'Two-Factor Authentication',
  subtitle = 'Enter the 6-digit code from your authenticator app to finish signing in.',
  cancelLabel = 'Sign Out',
  step,
}: {
  onVerified: () => void
  onSignOut: () => void
  title?: string
  subtitle?: string
  cancelLabel?: string
  /** Where this sits in its flow. */
  step?: AuthStep
}) {
  const [code, setCode] = useState('')
  const [verifying, setVerifying] = useState(false)
  // A wrong code flags the boxes orange and shows the banner above them; both
  // clear on typing. System errors (no factor, challenge failure) still toast.
  const [codeInvalid, setCodeInvalid] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (code.length < 6 || verifying) return
    setVerifying(true)
    const factors = await supabase.auth.mfa.listFactors()
    const totp = factors.data?.totp?.find((f) => f.status === 'verified') ?? factors.data?.totp?.[0]
    if (!totp) {
      setVerifying(false)
      notifyError('No authenticator found for your account.')
      return
    }
    const challenge = await supabase.auth.mfa.challenge({ factorId: totp.id })
    if (challenge.error) {
      setVerifying(false)
      notifyError(challenge.error.message)
      return
    }
    const verify = await supabase.auth.mfa.verify({ factorId: totp.id, challengeId: challenge.data.id, code })
    setVerifying(false)
    if (verify.error) {
      setCodeInvalid(true)
      setCode('')
      return
    }
    onVerified()
  }

  return (
    <MfaCard title={title} subtitle={subtitle}
      step={step}
      onSubmit={onSubmit}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className={BUTTON_CANCEL}
            onClick={onSignOut}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            className={BUTTON_SAVE}
            disabled={verifying || code.length < 6}
            onClick={onSubmit}
          >
            {verifying ? <Spinner /> : 'Verify'}
          </Button>
        </>
      }
    >
      {codeInvalid && (
        <AlertBanner title="Incorrect code">
          Enter the code your authenticator app shows. It changes periodically.
        </AlertBanner>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mfa-code" className="text-body font-normal">
          Verification Code
          <RequiredMark />
        </Label>
        <CodeInput
          value={code}
          onChange={(v) => {
            setCode(v)
            setCodeInvalid(false)
          }}
          invalid={codeInvalid}
        />
      </div>
    </MfaCard>
  )
}
