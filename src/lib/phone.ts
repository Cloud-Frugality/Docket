// Telephone numbers, stored in E.164 and shown with a country prefix.
//
// No library: libphonenumber is about 150KB, too much for a field that is a
// note to a human. We enforce only the E.164 rule that protects the backend
// (a plus, a country code, at most 15 digits), mirrored and drift-tested in
// _shared/validation.ts.

/**
 * Dial codes for the countries in COUNTRY_CODES. Intl has no dial-code data,
 * so this has to be written out; a test fails if a country has no code here.
 */
export const DIAL_CODES: Record<string, string> = {
  AE: '971', AR: '54', AT: '43', AU: '61', BD: '880', BE: '32', BG: '359', BH: '973',
  BR: '55', BW: '267', CA: '1', CH: '41', CL: '56', CN: '86', CO: '57', CR: '506',
  CZ: '420', DE: '49', DK: '45', DO: '1', DZ: '213', EC: '593', EE: '372', EG: '20',
  ES: '34', ET: '251', FI: '358', FJ: '679', FR: '33', GB: '44', GH: '233', GR: '30',
  HK: '852', HR: '385', HU: '36', ID: '62', IE: '353', IL: '972', IN: '91', IQ: '964',
  IS: '354', IT: '39', JM: '1', JO: '962', JP: '81', KE: '254', KH: '855', KR: '82',
  KW: '965', LB: '961', LK: '94', LT: '370', LU: '352', LV: '371', MA: '212', MT: '356',
  MU: '230', MX: '52', MY: '60', MZ: '258', NA: '264', NG: '234', NL: '31', NO: '47',
  NP: '977', NZ: '64', OM: '968', PA: '507', PE: '51', PH: '63', PK: '92', PL: '48',
  PT: '351', PY: '595', QA: '974', RO: '40', RS: '381', RU: '7', SA: '966', SE: '46',
  SG: '65', SI: '386', SK: '421', SN: '221', TH: '66', TN: '216', TR: '90', TW: '886',
  TZ: '255', UA: '380', UG: '256', US: '1', UY: '598', VE: '58', VN: '84', ZA: '27',
  ZM: '260', ZW: '263',
}

/** The most digits E.164 allows in a whole number, country code included. */
export const E164_MAX_DIGITS = 15
/** The fewest that could plausibly reach anyone. */
const E164_MIN_DIGITS = 8

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '')
}

/**
 * The form the database holds: a plus and nothing but digits. Empty in, empty
 * out, because the field is optional.
 */
export function toE164(dialCode: string, nationalNumber: string): string {
  const national = digitsOnly(nationalNumber)
  if (!national) return ''
  return `+${digitsOnly(dialCode)}${national}`
}

/**
 * Split a stored number back into the picker's two halves.
 *
 * Matches the longest dial code, because a shorter one can be a prefix of a
 * longer one. Falling back to the default country keeps an unparseable value
 * visible and editable rather than blanking it.
 */
export function fromE164(value: string, fallbackCountry: string): { country: string; national: string } {
  const digits = digitsOnly(value)
  if (!digits) return { country: fallbackCountry, national: '' }

  let bestCountry = ''
  let bestCode = ''
  for (const [country, code] of Object.entries(DIAL_CODES)) {
    if (digits.startsWith(code) && code.length > bestCode.length) {
      bestCode = code
      bestCountry = country
    }
  }
  // Several countries share a code (+1 is Canada, the US, Jamaica and more), so
  // the country the caller already knows wins the tie.
  if (bestCode && DIAL_CODES[fallbackCountry as keyof typeof DIAL_CODES] === bestCode) bestCountry = fallbackCountry

  if (!bestCode) return { country: fallbackCountry, national: digits }
  return { country: bestCountry, national: digits.slice(bestCode.length) }
}

/**
 * Group the national part for display: the last four digits together, then
 * threes working backwards. Display only; the stored value has no spaces.
 *
 * Grouping from the right matches how numbers are spoken, since numbering
 * plans put the subscriber's block at the end ("11 575 3269", not
 * "115 753 269"). It's exactly right for South Africa, Ireland and North
 * America and readable everywhere else.
 */
export function groupNational(national: string): string {
  const digits = digitsOnly(national)
  if (digits.length <= 4) return digits

  const tail = digits.slice(-4)
  const head = digits.slice(0, -4)
  const groups: string[] = []
  for (let i = head.length; i > 0; i -= 3) {
    groups.unshift(head.slice(Math.max(0, i - 3), i))
  }
  return [...groups, tail].join(' ')
}

/**
 * null when the number is acceptable, else why not. An empty number is fine
 * because the field is optional.
 */
export function phoneError(value: string): string | null {
  if (!value) return null
  if (!value.startsWith('+')) return 'A phone number needs its country code.'
  const digits = digitsOnly(value)
  if (digits.length < E164_MIN_DIGITS) return 'That phone number is too short.'
  if (digits.length > E164_MAX_DIGITS) return 'That phone number is too long.'
  return null
}
