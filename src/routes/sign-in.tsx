import { useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { Eye, EyeOff, Lock, Mail } from 'lucide-react'
import { useAuth } from '@/context/auth-context'
import { cn } from '@/lib/utils'
import { AlertBanner } from '@/components/shared/alert-banner'
import { AuthFieldError, AuthFieldShell, AUTH_INVALID_ICON, AUTH_INVALID_PLACEHOLDER } from '@/components/auth/auth-field'
import { AUTH_EMAIL_PATTERN } from '@/lib/email'
import { AuthShell } from '@/components/auth/auth-shell'
import { SIGN_IN_STEPS } from '@/lib/auth-link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/shared/required-mark'
import { Spinner } from '@/components/ui/spinner'
import { PASSWORD_MAX } from '@/lib/constants'
import { BUTTON_SAVE } from '@/lib/ui-classes'


// 13px / weight 400. md:text-body is required as well: the Input primitive bakes in
// `md:text-sm`, and an unprefixed override can't beat a media-query rule.
const FIELD_TEXT = 'text-body md:text-body'

// Lucide's default stroke is 2; 1.5 reads lighter at 16px.
const ICON_STROKE = 1.5

// The card scales and fades in on load. On success it hands straight over to
// the app, with no exit animation in front of the authenticator step.
const CARD_ENTER = 'animate-in fade-in-0 zoom-in-75 duration-600 ease-out'

const EMAIL_MAX = 254 // RFC 5321 maximum address length

// Beyond `@`, real addresses also need `.`, `_`, `-` and `+`, so those are permitted
// too — restricting to `@` alone would reject every ordinary email.
const EMAIL_ALLOWED_CHARS = /^[A-Za-z0-9@._+-]+$/

// The two fields' rules, written by hand because zod would be a fifth of the
// bundle every visitor downloads before signing in. Each returns the first
// rule the value breaks.
function emailProblem(value: string): string | null {
  if (!value) return 'Enter your email address.'
  if (value.length > EMAIL_MAX) return `Email address must be ${EMAIL_MAX} characters or fewer.`
  if (!EMAIL_ALLOWED_CHARS.test(value)) return 'Email address contains unsupported characters.'
  if (!AUTH_EMAIL_PATTERN.test(value)) return 'Enter a valid email address.'
  return null
}

function passwordProblem(value: string): string | null {
  if (!value) return 'Enter your password.'
  if (value.length > PASSWORD_MAX) return `Password must be ${PASSWORD_MAX} characters or fewer.`
  return null
}

export default function SignInRoute() {
  const { session, signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  // A refused sign-in, shown in the card above the fields rather than as a
  // toast. Cleared as either field is edited.
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [attempted, setAttempted] = useState(false)
  // A focused field always shows its normal chrome; the warning treatment only
  // returns on blur if it's still invalid.
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null)
  // An existing session (already signed in, or the one this form just made)
  // goes straight in; the MFA gate takes it from there. To "/" so
  // LandingRedirect can pick the role's own landing page.
  if (session) return <Navigate to="/" replace />

  // Derived rather than stored, so a field's highlight clears itself as soon as its
  // value becomes valid — no need to reset anything on every keystroke.
  const trimmedEmail = email.trim()
  const emailIssue = emailProblem(trimmedEmail)
  const passwordIssue = passwordProblem(password)
  const emailInvalid = attempted && emailIssue !== null
  const passwordInvalid = attempted && passwordIssue !== null
  // Suppress the visual flag while the field is focused (aria-invalid still
  // tracks the real state for assistive tech).
  const emailFlagged = emailInvalid && focusedField !== 'email'
  const passwordFlagged = passwordInvalid && focusedField !== 'password'
  // The rule's own words for each flagged field.
  const emailError = emailFlagged ? emailIssue : null
  const passwordError = passwordFlagged ? passwordIssue : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setAttempted(true)

    if (emailIssue !== null || passwordIssue !== null) {
      // Field-level validation shows inline (orange border, warning icon,
      // "…Missing" placeholder); a refused sign-in shows in the banner above
      // the fields.
      return
    }

    setSubmitting(true)
    setFailure(null)
    const result = await signIn(trimmedEmail, password)

    if (result.error) {
      setSubmitting(false)
      setFailure(result.error)
      return
    }
    // Leave `submitting` set: the spinner holds until the new session redirects.
  }

  return (
    <AuthShell
      // Title case, like every other heading in the app.
      title="Sign In"
      subtitle="Enter your work email and password. You'll confirm with your authenticator app next."
      step={{ steps: SIGN_IN_STEPS, current: 0 }}
      onSubmit={handleSubmit}
      className={CARD_ENTER}
      footer={
        <Button type="submit" disabled={submitting} className={BUTTON_SAVE}>
          {submitting ? <Spinner /> : 'Sign In'}
        </Button>
      }
    >
      {failure && (
        // Wrong credentials get their own wording; anything else (the auth
        // service unreachable, a locked account) names itself in the body.
        <AlertBanner title={failure === 'Invalid email or password.' ? 'Invalid email or password' : "Couldn't sign you in"}>
          {failure === 'Invalid email or password.' ? 'Check both and try again, or reset your password below.' : failure}
        </AlertBanner>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email" className="text-body font-normal">
          Email Address
          <RequiredMark />
        </Label>
        <AuthFieldShell icon={Mail} invalid={emailFlagged}>
          <Input
            id="email"
            type="email"
            autoComplete="off"
            spellCheck={false}
            maxLength={EMAIL_MAX}
            placeholder="Enter Email Address"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              setFailure(null)
            }}
            onFocus={() => setFocusedField('email')}
            onBlur={() => setFocusedField(null)}
            required
            aria-invalid={emailInvalid}
            aria-describedby={emailError ? 'email-error' : undefined}
            className={cn(
              'flex-1 rounded-none border-0 bg-transparent focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent',
              emailFlagged ? AUTH_INVALID_PLACEHOLDER : 'placeholder:text-muted-foreground!',
              FIELD_TEXT,
            )}
          />
        </AuthFieldShell>
        <AuthFieldError id="email-error" message={emailError} />
      </div>

      {/* No bottom margin: the body's py-6 owns the gap to the footer, the
          same 24px the divider gets above the first label. */}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password" className="text-body font-normal">
          Password
          <RequiredMark />
        </Label>
        <AuthFieldShell icon={Lock} invalid={passwordFlagged}>
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            maxLength={PASSWORD_MAX}
            placeholder="Enter Password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setFailure(null)
            }}
            onFocus={() => setFocusedField('password')}
            onBlur={() => setFocusedField(null)}
            required
            aria-invalid={passwordInvalid}
            aria-describedby={passwordError ? 'password-error' : undefined}
            className={cn(
              'flex-1 rounded-none border-0 bg-transparent focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent',
              passwordFlagged ? AUTH_INVALID_PLACEHOLDER : 'placeholder:text-muted-foreground!',
              FIELD_TEXT,
            )}
          />
          {/* Stays put while the field is flagged, so the field doesn't
              rearrange itself to make room for a warning. */}
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className={cn('flex h-full items-center px-3', passwordFlagged ? AUTH_INVALID_ICON : 'text-foreground')}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              <EyeOff size={16} strokeWidth={ICON_STROKE} />
            ) : (
              <Eye size={16} strokeWidth={ICON_STROKE} />
            )}
          </button>
        </AuthFieldShell>
        <AuthFieldError id="password-error" message={passwordError} />
        <Link
          to="/forgot-password"
          state={{ email }}
          className="mt-2 self-end text-helper text-foreground-dim transition-colors hover:text-foreground"
        >
          Forgot your password?
        </Link>
      </div>
    </AuthShell>
  )
}
