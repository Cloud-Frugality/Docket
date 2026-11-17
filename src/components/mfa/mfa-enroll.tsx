import { useEffect, useRef, useState, type FormEvent } from 'react'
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

// Device registration: enrol a TOTP factor, show its QR for the user to scan
// with their authenticator app, then verify a code to activate it. On success
// the session is promoted to AAL2 and onEnrolled fires.
export function MfaEnroll({
  onEnrolled,
  onSignOut,
  step,
}: {
  onEnrolled: () => void
  onSignOut: () => void
  /** Where this sits in its flow. */
  step?: AuthStep
}) {
  // Guard against the effect running twice (StrictMode) enrolling two factors.
  const started = useRef(false)
  const [qr, setQr] = useState('')
  const [secret, setSecret] = useState('')
  const [factorId, setFactorId] = useState('')
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [verifying, setVerifying] = useState(false)
  // A wrong code flags the field orange (inline); cleared on typing. Setup /
  // challenge failures still toast as major issues.
  const [codeInvalid, setCodeInvalid] = useState(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(async () => {
      // Best-effort clear of the factors we can see. listFactors() only returns
      // verified ones, so we enrol without a friendly name below: the unique
      // index ignores empty names, so a leftover unverified factor can't block
      // re-enrolling.
      const { data: existing } = await supabase.auth.mfa.listFactors()
      for (const f of existing?.all ?? []) {
        if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' })
      if (error) {
        notifyError(error.message || 'Unable to start MFA setup.')
        setLoading(false)
        return
      }
      setFactorId(data.id)
      setQr(data.totp.qr_code)
      setSecret(data.totp.secret)
      setLoading(false)
    })()
  }, [])

  async function onVerify(e: FormEvent) {
    e.preventDefault()
    if (!factorId || code.length < 6 || verifying) return
    setVerifying(true)
    const challenge = await supabase.auth.mfa.challenge({ factorId })
    if (challenge.error) {
      setVerifying(false)
      notifyError(challenge.error.message)
      return
    }
    const verify = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code })
    setVerifying(false)
    if (verify.error) {
      setCodeInvalid(true)
      setCode('')
      return
    }
    onEnrolled()
  }

  return (
    <MfaCard
      title="Set Up Two-Factor Authentication"
      subtitle="Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator), then enter the 6-digit code to confirm."
      step={step}
      onSubmit={onVerify}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            className={BUTTON_CANCEL}
            onClick={onSignOut}
          >
            Sign Out
          </Button>
          <Button
            type="button"
            className={BUTTON_SAVE}
            disabled={loading || verifying || code.length < 6}
            onClick={onVerify}
          >
            {verifying ? <Spinner /> : 'Verify & Enable'}
          </Button>
        </>
      }
    >

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
          <Spinner /> <span className="text-helper">Preparing your setup…</span>
        </div>
      ) : (
        <>
          {/* White plate so the QR scans reliably on the dark card. */}
          <div className="flex justify-center">
            <div className="rounded-input bg-white p-3">
              <img src={qr} alt="Authenticator QR code" width={176} height={176} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-helper text-foreground-dim">Can't scan, enter this key in your application:</span>
            <code className="rounded-input border border-input bg-input-bg px-3 py-2 text-center text-body tracking-wider break-all text-foreground select-all">
              {secret}
            </code>
          </div>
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
        </>
      )}
    </MfaCard>
  )
}
