import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { execSync } from 'node:child_process'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The CSP in index.html allows two things only dev needs: 'unsafe-inline' in
// script-src (React Fast Refresh's preamble is inline) and ws://localhost in
// connect-src (HMR). The app has no inline scripts (theme-init.js is external
// for this reason), so the build strips both.
function strictCspOnBuild(): Plugin {
  return {
    name: 'strict-csp-on-build',
    apply: 'build',
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
        .replace(' ws://localhost:* ws://127.0.0.1:*', '')
    },
  }
}

// Clickjacking protection, as headers because a meta-delivered CSP cannot
// carry frame-ancestors. X-Frame-Options rides along for older browsers.
const FRAMING_HEADERS = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
}

/** The short commit the build came from, or "dev" outside a git checkout. */
function appVersion(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), strictCspOnBuild()],
  // react-draggable's browser bundle reads process.env.DRAGGABLE_DEBUG inside
  // its drag handlers; `process` doesn't exist in the browser, so without this
  // replacement every grid drag/resize dies on a ReferenceError.
  define: {
    'process.env.DRAGGABLE_DEBUG': 'false',
    // Shown at the foot of Settings so a bug report can say which build it was.
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  // frame-ancestors only counts as a response header (see the note in
  // index.html), so dev and preview send it themselves. The production host
  // must send the same two headers; nothing in the bundle can do it.
  server: { headers: FRAMING_HEADERS },
  preview: { headers: FRAMING_HEADERS },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Code splitting comes from the React.lazy boundaries in App.tsx, which keep
  // Recharts and react-grid-layout off the sign-in path. Don't group the viz
  // libraries by hand: the chunker then parks helpers the eager graph shares
  // (react-is, lodash, fast-equals) inside that group and drags the whole chunk
  // back onto the sign-in path. Check dist/index.html's modulepreload list if
  // this changes.
  //
  // The only groups are for libraries the sign-in path loads anyway (React,
  // the router, Supabase), named by exact package so no shared helper gets
  // swept in. They keep the entry chunk under the 500 KB warning without
  // changing what the first load fetches, and browsers keep them across
  // releases because they only change on an upgrade.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'vendor-router', test: /[\\/]node_modules[\\/]react-router[\\/]/ },
            { name: 'vendor-supabase', test: /[\\/]node_modules[\\/](@supabase[\\/][^\\/]+|iceberg-js)[\\/]/ },
          ],
        },
      },
    },
  },
})
