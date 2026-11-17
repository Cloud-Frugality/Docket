import { useState, type FormEvent } from 'react'
import { notifyError } from '@/lib/notify'
import { useLocation, useNavigate } from 'react-router'
import { Mail } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BUTTON_CANCEL, BUTTON_SAVE } from '@/lib/ui-classes'
import { supabase } from '@/lib/supabase'
import { AuthFieldError, AuthFieldShell, AUTH_INVALID_PLACEHOLDER } from '@/components/auth/auth-field'
import { AUTH_EMAIL_PATTERN } from '@/lib/email'
import { AuthShell } from '@/components/auth/auth-shell'
import { AUTH_LINK_PENDING_KEY, PASSWORD_SETUP_DONE_KEY, RESET_STEPS } from '@/lib/auth-link'
import { CodeInput } from '@/components/mfa/mfa-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/shared/required-mark'
import { Spinner } from '@/components/ui/spinner'

// The reset password form. Both steps stay in one tab: the email, then the code
// Supabase mails to it. A typed code avoids a second tab, and mail scanners
// can't spend it the way they spend a link. verifyOtp signs the session in and
// set-password takes over from there.

// The code's length is the project's mailer_otp_length (Supabase auth config).
const RESET_CODE_LENGTH = 6

// 13px / weight 400 — the Input primitive bakes in md:text-sm (see sign-in).
const FIELD_TEXT = 'text-body md:text-body'

export default function ForgotPasswordRoute() {
  const navigate = useNavigate()
  const location = useLocation()
  const prefill = (location.state as { email?: string } | null)?.email ?? ''
  const [email, setEmail] = useState(prefill)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [codeInvalid, setCodeInvalid] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [focused, setFocused] = useState(false)

  const trimmedEmail = email.trim()
  const emailValid = AUTH_EMAIL_PATTERN.test(trimmedEmail)
  const emailInvalid = attempted && !emailValid
  // Suppressed while focused, so the field reverts to normal chrome as you type.
  const emailFlagged = emailInvalid && !focused
  const emailError = emailFlagged
    ? email.trim()
      ? 'Enter a valid email address.'
      : 'Enter your email address.'
    : null

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setAttempted(true)
    if (!emailValid) return // an invalid email flags the field inline
    setSending(true)
    const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail)
    setSending(false)
    if (error) {
      // A send failure is a major/system issue — surface it as a toast.
      notifyError(error.message)
      return
    }
    // The code step is shown whether or not the address has an account, and
    // its wording stays non-committal, so the screen says nothing either way.
    setSent(true)
  }

  async function onVerify(e: FormEvent) {
    e.preventDefault()
    if (!emailValid || code.length < RESET_CODE_LENGTH || verifying) return
    setVerifying(true)
    const { error } = await supabase.auth.verifyOtp({ email: trimmedEmail, token: code, type: 'recovery' })
    setVerifying(false)
    if (error) {
      // A wrong or expired code flags the boxes, like a wrong authenticator code.
      setCodeInvalid(true)
      setCode('')
      return
    }
    // Signed in at this point. Mark the tab as mid-reset so set-password runs
    // before anything else, the same two keys /auth/confirm writes for a link.
    try {
      sessionStorage.removeItem(PASSWORD_SETUP_DONE_KEY)
      sessionStorage.setItem(AUTH_LINK_PENDING_KEY, 'recovery')
    } catch {
      // Blocked storage: set-password is still where we go next.
    }
    navigate('/set-password', { replace: true })
  }

  if (sent) {
    return (
      <AuthShell
        title="Enter Your Code"
        subtitle={`If ${emailValid ? trimmedEmail : 'that address'} has an account, we've emailed it a reset code. It expires in 15 minutes.`}
        step={{ steps: RESET_STEPS, current: 1 }}
        onSubmit={onVerify}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              className={BUTTON_CANCEL}
              onClick={() => {
                setSent(false)
                setCode('')
                setCodeInvalid(false)
              }}
            >
              Back
            </Button>
            <Button type="submit" disabled={verifying || code.length < RESET_CODE_LENGTH} className={BUTTON_SAVE}>
              {verifying ? <Spinner /> : 'Continue'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reset-code" className="text-body font-normal">
            Reset Code
            <RequiredMark />
          </Label>
          <CodeInput
            id="reset-code"
            length={RESET_CODE_LENGTH}
            value={code}
            onChange={(v) => {
              setCode(v)
              setCodeInvalid(false)
            }}
            invalid={codeInvalid}
          />
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Reset Password"
      subtitle="Enter your account email and we'll send you a code to set a new password."
      step={{ steps: RESET_STEPS, current: 0 }}
      onSubmit={onSubmit}
      footer={
        <>
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => navigate('/sign-in')}>
            Back to Sign In
          </Button>
          <Button type="submit" disabled={sending} className={BUTTON_SAVE}>
            {sending ? <Spinner /> : 'Send Code'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reset-email" className="text-body font-normal">
          Email Address
          <RequiredMark />
        </Label>
        <AuthFieldShell icon={Mail} invalid={emailFlagged}>
          <Input
            id="reset-email"
            type="email"
            autoComplete="off"
            spellCheck={false}
            maxLength={254}
            placeholder="Enter Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            required
            aria-invalid={emailInvalid}
            aria-describedby={emailError ? 'reset-email-error' : undefined}
            className={cn(
              'flex-1 rounded-none  border-0 bg-transparent focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent',
              emailFlagged ? AUTH_INVALID_PLACEHOLDER : 'placeholder:text-muted-foreground!',
              FIELD_TEXT,
            )}
          />
        </AuthFieldShell>
        <AuthFieldError id="reset-email-error" message={emailError} />
      </div>
    </AuthShell>
  )
}
