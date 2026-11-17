import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FIELD_SELECT_CONTENT, FIELD_SELECT_ITEM, NO_AUTOFILL } from '@/components/shared/dialog-form'
import { COUNTRIES } from '@/lib/constants'
import { DIAL_CODES, E164_MAX_DIGITS, digitsOnly, fromE164, groupNational, toE164 } from '@/lib/phone'

/** Countries with a dial code. A test in tests/lib/phone.test.ts keeps that to all of them. */
const DIALLABLE = COUNTRIES.filter((c) => !!DIAL_CODES[c.code])

/**
 * A phone number as a country prefix plus a national number. The value in and
 * out is E.164 (`+27116369111`). The split stops people typing a number with
 * no country code or the wrong one assumed. Only digits are accepted, and the
 * 15-digit limit is enforced as you type rather than refused on save.
 */
export function PhoneField({
  value,
  onChange,
  defaultCountry = 'ZA',
  invalid,
  placeholder = 'Phone Number',
}: {
  /** E.164, or empty. */
  value: string
  onChange: (next: string) => void
  /** Which prefix an empty field starts on. */
  defaultCountry?: string
  invalid?: boolean
  placeholder?: string
}) {
  // The prefix picked here. With no number typed yet the value stays empty, so
  // without this the pick would snap back to the default.
  const [picked, setPicked] = useState<string | null>(null)
  const { country, national } = useMemo(() => fromE164(value, picked ?? defaultCountry), [value, picked, defaultCountry])
  const dialCode = DIAL_CODES[country] ?? DIAL_CODES[defaultCountry] ?? ''
  // What's left of E.164's limit after the country code.
  const maxNational = Math.max(1, E164_MAX_DIGITS - dialCode.length)

  return (
    // One field rather than two controls, since a country code and a number
    // are one answer. The shell owns the border and fill.
    <div
      className={cn(
        'flex h-row items-stretch overflow-hidden rounded-input border bg-input-bg',
        // focus-within so the whole field lights up whichever half has the caret.
        'focus-within:border-ring',
        invalid ? 'border-warning/45' : 'border-input hover:border-input-hover',
      )}
    >
      <Select
        value={country}
        onValueChange={(nextCountry) => {
          setPicked(nextCountry)
          // Keep the national number when the country changes: picking the
          // wrong flag first is a common slip.
          onChange(toE164(DIAL_CODES[nextCountry] ?? '', national))
        }}
      >
        <SelectTrigger
          aria-label="Country code"
          className={cn(
            // Sized for the longest code, like "+971". The primitive clips
            // rather than wraps, so this errs wide. The data-[size=default] and
            // dark: prefixes are needed to beat the primitive's own variants,
            // which would otherwise paint a second box inside the field.
            'data-[size=default]:h-full w-[104px] shrink-0 gap-1.5 px-2.5 text-body',
            'rounded-none border-0 shadow-none',
            'bg-transparent dark:bg-transparent hover:bg-transparent dark:hover:bg-transparent',
            'focus:ring-0 focus-visible:ring-0',
          )}
        >
          <SelectValue>
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <img
                src={`/flags/${country}.png`}
                alt=""
                loading="lazy"
                className="size-4 shrink-0"
              />
              <span className="shrink-0 tabular-nums">+{dialCode}</span>
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className={cn(FIELD_SELECT_CONTENT, 'max-h-[210px]')}>
          {DIALLABLE.map((c) => (
            <SelectItem key={c.code} value={c.code} className={FIELD_SELECT_ITEM}>
              <img
                src={`/flags/${c.code}.png`}
                alt=""
                loading="lazy"
                className="size-4 shrink-0"
              />
              <span className="min-w-0 truncate">{c.name}</span>
              <span className="ml-auto pl-2 text-muted-foreground tabular-nums">+{DIAL_CODES[c.code]}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Full height, since an inset rule reads as a seam between two boxes. */}
      <span aria-hidden className="w-px shrink-0 bg-border" />

      <Input
        type="tel"
        inputMode="tel"
        autoComplete={NO_AUTOFILL}
        value={groupNational(national)}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        className={cn(
          'h-full min-w-0 flex-1 px-3 text-body md:text-body tabular-nums',
          // dark: prefixed, as on the trigger above.
          'rounded-none border-0 shadow-none bg-transparent dark:bg-transparent',
          'focus-visible:ring-0 aria-invalid:ring-0 aria-invalid:border-0',
          invalid && 'placeholder:text-warning/70',
        )}
        onChange={(e) => {
          const typed = digitsOnly(e.target.value).slice(0, maxNational)
          onChange(toE164(dialCode, typed))
        }}
      />
    </div>
  )
}
