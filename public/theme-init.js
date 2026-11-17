// Apply the stored theme before first paint. Without this, a light-theme user
// gets a dark flash while the bundle loads and React mounts. Mirrors
// readStoredTheme() in src/context/theme-context.tsx — keep the storage key and
// the default in step with it.
//
// Lives as an external file (not inline in index.html) so the production CSP
// can be `script-src 'self'` with no 'unsafe-inline' — the whole point of the
// hardening; see the CSP comment in index.html. Loaded as a blocking classic
// script in <head>, so it still runs before first paint.
try {
  if (localStorage.getItem('stencil-theme') === 'light') {
    document.documentElement.classList.remove('dark')
  }
} catch {
  /* storage disabled (private mode) — keep the default */
}
