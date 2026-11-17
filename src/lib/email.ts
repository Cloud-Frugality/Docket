// Two deliberately different email rules: a loose shape check for addresses
// validated properly elsewhere, and what a sign-in screen accepts.

// A loose shape check, mirroring the server's isEmail. GoTrue does the real
// validation when an address becomes a login.
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// zod's default email pattern, copied so the sign-in screens can check
// addresses without loading zod.
export const AUTH_EMAIL_PATTERN = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+.-]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/
