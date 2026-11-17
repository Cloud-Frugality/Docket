import { useState, type FormEvent, type ReactNode } from 'react'
import { notifyError } from '@/lib/notify'
import { useNavigate } from 'react-router'
import { Circle, CircleCheck, Eye, EyeOff, Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { AuthFieldError, AuthFieldShell, AUTH_INVALID_ICON, AUTH_INVALID_PLACEHOLDER } from '@/components/auth/auth-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/shared/required-mark'
import { Spinner } from '@/components/ui/spinner'
import { MfaChallenge } from '@/components/mfa/mfa-challenge'
import { useAuth } from '@/context/auth-context'
import { INVITE_STEPS, PASSWORD_SETUP_DONE_KEY, RESET_STEPS, authLinkType } from '@/lib/auth-link'
import { AuthShell } from '@/components/auth/auth-shell'
import { PASSWORD_MAX } from '@/lib/constants'
import { BUTTON_SAVE } from '@/lib/ui-classes'

// Where an invite or password reset lands once the user is signed in: this
// sets a password so they can sign in normally. The MFA gate sends them here
// first, and the DONE flag below stops it looping once the password is saved.

const PASSWORD_MIN = 8

// 13px / weight 400 — the Input primitive bakes in md:text-sm (see sign-in).
const FIELD_TEXT = 'text-body md:text-body'
const FIELD_BASE = cn('flex-1 rounded-none border-0 bg-transparent focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent', FIELD_TEXT)
// The drawers' muted placeholder grey (the ! beats the primitive's own colour).
// A flagged field swaps to AUTH_INVALID_PLACEHOLDER.
const PLACEHOLDER_NORMAL = 'placeholder:text-muted-foreground!'
const ICON_STROKE = 1.5

// The four character classes, all required. Order matches the checklist.
const CHAR_TYPES = [
  { re: /[0-9]/, label: 'At least 1 number' },
  { re: /[a-z]/, label: 'At least 1 lowercase letter' },
  { re: /[A-Z]/, label: 'At least 1 uppercase letter' },
  { re: /[^A-Za-z0-9]/, label: 'At least 1 special character' },
] as const

// Strength tiers, indexed 0–4 (score = length band + type-diversity band). The
// bar fills and colours by tier; index 0 is the empty state.
const STRENGTH = [
  { label: '', fill: '', text: '' },
  { label: 'Weak', fill: 'bg-error', text: 'text-error' },
  { label: 'Fair', fill: 'bg-warning', text: 'text-warning' },
  { label: 'Good', fill: 'bg-info', text: 'text-info' },
  { label: 'Strong', fill: 'bg-success', text: 'text-success' },
] as const

export default function SetPasswordRoute() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  // A password reset for an MFA-enrolled account: the recovery link only grants
  // an AAL1 session, but Supabase requires AAL2 to change the password. When the
  // account has a verified authenticator we swap this view for the TOTP
  // challenge, then save once the session is elevated.
  const [step, setStep] = useState<'form' | 'mfa'>('form')
  // Where this screen sits in its flow: a reset is Request Code >
  // Enter Code > New Password > Authenticator, an invite Accept Invitation >
  // Set Password > Authenticator.
  const invite = authLinkType() === 'invite'
  const flowSteps = invite ? INVITE_STEPS : RESET_STEPS
  const passwordStep = invite ? 1 : 2
  const [attempted, setAttempted] = useState(false)
  const [focusedField, setFocusedField] = useState<'new' | 'confirm' | null>(null)
  // Set when the server rejects the password as the same as the old one; flags
  // the new-password field inline. Cleared as the field is edited.
  const [samePassword, setSamePassword] = useState(false)

  // Live requirement + strength state, recomputed each render as they type.
  const metTypes = CHAR_TYPES.map((t) => t.re.test(password))
  const typeCount = metTypes.filter(Boolean).length
  const hasLength = password.length >= PASSWORD_MIN
  const meetsAll = hasLength && typeCount === CHAR_TYPES.length
  const matches = confirm.length > 0 && password === confirm
  const rawScore =
    (password.length >= 12 ? 2 : password.length >= PASSWORD_MIN ? 1 : 0) +
    (typeCount >= 4 ? 2 : typeCount >= 3 ? 1 : 0)
  // Any typed-but-weak password still reads as at least "Weak" rather than empty.
  const score = password ? Math.max(rawScore, 1) : 0

  // Field flags for the inline treatment. Suppressed while the field is focused
  // so it reverts to normal chrome as you type. The requirements list gives the
  // detail; a server-side rejection (e.g. same as old password) still toasts.
  const newInvalid = attempted && (password.length > PASSWORD_MAX || !meetsAll)
  const confirmInvalid = attempted && !matches
  const newFlagged = (newInvalid || samePassword) && focusedField !== 'new'
  const confirmFlagged = confirmInvalid && focusedField !== 'confirm'
  // In words, under the field.
  const newError = !newFlagged
    ? null
    : samePassword
      ? 'Your new password must be different from your current one.'
      : !password
        ? 'Enter a new password.'
        : password.length > PASSWORD_MAX
          ? `Password must be ${PASSWORD_MAX} characters or fewer.`
          : 'Meet every requirement listed below.'
  const confirmError = !confirmFlagged ? null : confirm ? 'The passwords do not match.' : 'Re-enter your new password.'

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setAttempted(true)
    // The offending field flags itself; the requirements are also listed below.
    if (password.length > PASSWORD_MAX || !meetsAll || !matches) return
    await savePassword()
  }

  // The single write path. Attempting the update is what tells us what's wrong:
  // a genuinely valid new password trips the AAL2 requirement and routes to the
  // TOTP challenge, while a rejected password (e.g. same as the old one — which
  // Supabase only compares once the session is AAL2) drops back to the form so a
  // different one can be entered. An already-elevated session isn't re-challenged.
  async function savePassword() {
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (error) {
      // MFA-enrolled recovery sessions start at AAL1; Supabase requires AAL2
      // before it will change the password. Elevate via a TOTP challenge —
      // savePassword runs again on success, now AAL2.
      if (error.code === 'insufficient_aal' || /aal2/i.test(error.message)) {
        setStep('mfa')
        return
      }
      setStep('form')
      // "New password must differ from the old one" flags the field inline —
      // clear the inputs so the "Password Must Differ" placeholder shows and a
      // fresh pair can be entered. Any other failure is a major issue → toast.
      if (error.code === 'same_password' || /different from the old/i.test(error.message)) {
        setSamePassword(true)
        setPassword('')
        setConfirm('')
        return
      }
      notifyError(error.message || 'Unable to set the password.')
      return
    }
    sessionStorage.setItem(PASSWORD_SETUP_DONE_KEY, '1')
    navigate('/', { replace: true })
  }

  async function handleCancelMfa() {
    try {
      await signOut()
    } catch {
      // Best effort — either way, send them back to the start.
    }
    navigate('/sign-in', { replace: true })
  }

  if (step === 'mfa') {
    return (
      <MfaChallenge
        step={{ steps: flowSteps, current: passwordStep + 1 }}
        title="Confirm It's You"
        subtitle="Enter the 6-digit code from your authenticator app to confirm the password change."
        cancelLabel="Cancel"
        onVerified={savePassword}
        onSignOut={handleCancelMfa}
      />
    )
  }

  return (
    <AuthShell
      title="Set Your Password"
      subtitle="Choose the password you'll sign in with from now on, then you'll be taken to your workspace."
      step={{ steps: flowSteps, current: passwordStep }}
      onSubmit={onSubmit}
      footer={
        <Button type="submit" disabled={saving || !meetsAll || !matches} className={BUTTON_SAVE}>
          {saving ? <Spinner /> : 'Save Password'}
        </Button>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-password" className="text-body font-normal">
          New Password
          <RequiredMark />
        </Label>
        <AuthFieldShell icon={Lock} invalid={newFlagged}>
          <Input
            id="new-password"
            type={showNew ? 'text' : 'password'}
            autoComplete="new-password"
            spellCheck={false}
            maxLength={PASSWORD_MAX}
            placeholder="Enter New Password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setSamePassword(false)
            }}
            onFocus={() => setFocusedField('new')}
            onBlur={() => setFocusedField(null)}
            required
            aria-invalid={newInvalid || samePassword}
            aria-describedby={newError ? 'new-password-error' : undefined}
            className={cn(FIELD_BASE, newFlagged ? AUTH_INVALID_PLACEHOLDER : PLACEHOLDER_NORMAL)}
          />
          {/* Stays put while flagged — see sign-in. */}
          <RevealButton shown={showNew} invalid={newFlagged} onToggle={() => setShowNew((v) => !v)} />
        </AuthFieldShell>
        <AuthFieldError id="new-password-error" message={newError} />

        {/* Strength meter — always visible; a grey track/label until typing
            starts, then it fills and colours by tier. */}
        <div className="mt-1 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-pill bg-input">
            <div
              className={cn('h-full rounded-pill transition-all duration-200', STRENGTH[score].fill)}
              style={{ width: `${(score / 4) * 100}%` }}
            />
          </div>
          <span className={cn('w-16 shrink-0 text-right text-helper', score === 0 ? 'text-muted-foreground' : STRENGTH[score].text)}>
            {score === 0 ? 'Strength' : STRENGTH[score].label}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-password" className="text-body font-normal">
          Confirm Password
          <RequiredMark />
        </Label>
        <AuthFieldShell icon={Lock} invalid={confirmFlagged}>
          <Input
            id="confirm-password"
            type={showConfirm ? 'text' : 'password'}
            autoComplete="new-password"
            spellCheck={false}
            maxLength={PASSWORD_MAX}
            placeholder="Re-enter New Password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            onFocus={() => setFocusedField('confirm')}
            onBlur={() => setFocusedField(null)}
            required
            aria-invalid={confirmInvalid}
            aria-describedby={confirmError ? 'confirm-password-error' : undefined}
            className={cn(FIELD_BASE, confirmFlagged ? AUTH_INVALID_PLACEHOLDER : PLACEHOLDER_NORMAL)}
          />
          <RevealButton shown={showConfirm} invalid={confirmFlagged} onToggle={() => setShowConfirm((v) => !v)} />
        </AuthFieldShell>
        <AuthFieldError id="confirm-password-error" message={confirmError} />
      </div>

      {/* mt-2 plus the container's gap-4 gives 24px above this divider, matching
          the gap under the top one. */}

      {/* Requirements — each rule ticks green the moment it's met. */}
      <div className="flex flex-col gap-2 py-4">
        <p className="text-label text-foreground">Our Minimum Requirements:</p>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          <Requirement met={hasLength}>At least {PASSWORD_MIN} characters</Requirement>
          {CHAR_TYPES.map((t, i) => (
            <Requirement key={t.label} met={metTypes[i]}>
              {t.label}
            </Requirement>
          ))}
        </ul>
      </div>
    </AuthShell>
  )
}

// Turns orange with its field when flagged, like the field's own icon.
function RevealButton({ shown, invalid, onToggle }: { shown: boolean; invalid: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn('flex h-full items-center px-3', invalid ? AUTH_INVALID_ICON : 'text-foreground')}
      aria-label={shown ? 'Hide password' : 'Show password'}
    >
      {shown ? <EyeOff size={16} strokeWidth={ICON_STROKE} /> : <Eye size={16} strokeWidth={ICON_STROKE} />}
    </button>
  )
}

// One requirement row: a green filled check once met, a muted empty circle
// until then.
function Requirement({ met, children }: { met: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      {met ? (
        <CircleCheck size={16} strokeWidth={2} className="shrink-0 text-success" />
      ) : (
        <Circle size={16} strokeWidth={2} className="shrink-0 text-muted-foreground/50" />
      )}
      <span className={cn('text-body', met ? 'text-foreground' : 'text-foreground-dim/90')}>{children}</span>
    </li>
  )
}
