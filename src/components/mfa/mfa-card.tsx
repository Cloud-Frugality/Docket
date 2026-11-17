import { useEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { AuthShell, type AuthStep } from '@/components/auth/auth-shell'
import { AUTH_INVALID_BORDER } from '@/components/auth/auth-field'

/** The authenticator screens' frame: the shared AuthShell. */
export function MfaCard({
  title,
  subtitle,
  step,
  onSubmit,
  footer,
  children,
}: {
  title: string
  subtitle: string
  step?: AuthStep
  onSubmit: (e: FormEvent) => void
  footer: ReactNode
  children: ReactNode
}) {
  return (
    <AuthShell title={title} subtitle={subtitle} step={step} onSubmit={onSubmit} footer={footer}>
      {children}
    </AuthShell>
  )
}

// A one-time code, one box per digit. A pasted or autofilled code fills every
// box and the last digit submits the form. The value stays one compact string,
// so boxes can't be filled out of order. Emptying the value refocuses box one.
export function CodeInput({
  value,
  onChange,
  invalid,
  id = 'mfa-code',
  length = 6,
}: {
  value: string
  onChange: (value: string) => void
  invalid?: boolean
  /** On the first box, for the label's htmlFor. */
  id?: string
  /** How many digits, and so how many boxes. */
  length?: number
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([])
  // Set when the person (not the caller) completes the code, so a value the
  // caller puts back cannot submit on its own.
  const typedFull = useRef(false)
  // The box to focus once the new value has rendered. Focusing before then
  // would run that box's onFocus against the old value, which sends the cursor
  // back to the first empty box it can see.
  const pendingFocus = useRef<number | null>(null)

  const focusBox = (i: number) => boxes.current[Math.max(0, Math.min(i, length - 1))]?.focus()

  useEffect(() => {
    const boxAt = (i: number) => boxes.current[Math.max(0, Math.min(i, length - 1))]
    if (pendingFocus.current !== null) {
      boxAt(pendingFocus.current)?.focus()
      pendingFocus.current = null
    }
    if (value.length === length && typedFull.current) {
      typedFull.current = false
      // After the render, so the form's handler reads the full code.
      boxes.current[0]?.form?.requestSubmit()
    }
    if (value === '') boxAt(0)?.focus()
  }, [value, length])

  // Sets the value, then focuses box `at` once it has rendered. An unchanged
  // value never re-renders, so that focus happens straight away.
  function commit(next: string, at: number) {
    if (next === value) {
      focusBox(at)
      return
    }
    pendingFocus.current = at
    onChange(next)
  }

  // `at` defaults to the first empty box; a correction mid-code passes the box
  // after the one it changed.
  function update(next: string, at?: number) {
    const clean = next.replace(/\D/g, '').slice(0, length)
    typedFull.current = clean.length === length
    commit(clean, Math.min(at ?? clean.length, clean.length))
  }

  // Writes digits from box i onwards: one typed digit, or a whole pasted code.
  function fillFrom(i: number, digits: string) {
    if (digits.length >= length) update(digits)
    else update(value.slice(0, i) + digits + value.slice(i + digits.length), i + digits.length)
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      e.preventDefault()
      // Clears this box, or the one before it when this one is already empty.
      const at = value[i] ? i : i - 1
      if (at < 0) return
      commit(value.slice(0, at) + value.slice(at + 1), at)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      focusBox(i - 1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      focusBox(Math.min(i + 1, value.length))
    }
  }

  return (
    <div role="group" aria-label="Verification code" className="flex gap-2">
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            boxes.current[i] = el
          }}
          id={i === 0 ? id : undefined}
          aria-label={`Digit ${i + 1} of ${length}`}
          inputMode="numeric"
          // Only the first box offers the phone's code suggestion; it arrives as
          // all six digits at once and fillFrom spreads them.
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          autoFocus={i === 0}
          value={value[i] ?? ''}
          onFocus={(e) => {
            // Never past the next empty box, and a filled box is replaced by
            // whatever is typed into it.
            if (i > value.length) focusBox(value.length)
            else e.target.select()
          }}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '')
            if (!digits) return
            // Typing over a filled box leaves both digits; keep the new one.
            const typed = digits.length === 2 && value[i] ? digits.replace(value[i], '') : digits
            fillFrom(i, typed)
          }}
          onPaste={(e) => {
            e.preventDefault()
            const digits = e.clipboardData.getData('text').replace(/\D/g, '')
            if (digits) fillFrom(digits.length >= length ? 0 : i, digits)
          }}
          onKeyDown={(e) => onKeyDown(i, e)}
          aria-invalid={invalid}
          className={cn(
            // 38px like AuthFieldShell, matching the drawers' field height.
            'h-row w-full min-w-0 flex-1 rounded-input border bg-input-bg text-center text-body text-foreground tabular-nums transition-colors outline-none',
            invalid ? AUTH_INVALID_BORDER : 'border-input focus-visible:border-ring not-focus:hover:border-input-hover',
          )}
        />
      ))}
    </div>
  )
}
