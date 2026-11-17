import { lazy, Suspense, type ComponentType } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { RequireAuth, RequirePermission } from '@/routes/protected-route'
import { ScreenLoading } from '@/components/shared/page-loading'
import { isChunkLoadError } from '@/lib/chunk-load'
import SignInRoute from '@/routes/sign-in'
import ForgotPasswordRoute from '@/routes/forgot-password'
import AuthConfirmRoute from '@/routes/auth-confirm'
import LandingRedirect from '@/routes/landing-redirect'
import SetPasswordRoute from '@/routes/set-password'
import { MfaGate } from '@/routes/mfa-gate'

// The shell and the page routes load lazily so the sign-in path doesn't pay
// for charts and drawers. The auth routes above stay eager: they are the
// first paint.
/**
 * A lazily-loaded page that recovers from a deploy. Chunk names are hashed, so
 * a tab open across a deploy asks for files that are gone; a failed chunk gets
 * one reload per time window. If the browser defers the reload (unfocused
 * tabs do), the error surfaces so the boundary can offer a button.
 */
const RELOAD_KEY = 'stencil-chunk-reloaded-at'
const RELOAD_WINDOW_MS = 20_000
const RELOAD_GRACE_MS = 2_500

function readReloadStamp(): number {
  try {
    return Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
  } catch {
    // Storage blocked (private mode): treat it as never having reloaded, so
    // recovery is still attempted once per failure.
    return 0
  }
}

function lazyRoute<T extends { default: ComponentType }>(factory: () => Promise<T>) {
  return lazy(async () => {
    try {
      const module = await factory()
      try {
        sessionStorage.removeItem(RELOAD_KEY)
      } catch {
        // Nothing to clear if storage is unavailable.
      }
      return module
    } catch (error) {
      // Anything that is not a load failure is a real error in the page, and
      // reloading would only hide it.
      if (!isChunkLoadError(error)) throw error

      const stamp = readReloadStamp()
      const justTried = Number.isFinite(stamp) && Date.now() - stamp < RELOAD_WINDOW_MS
      if (!justTried) {
        try {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
        } catch {
          // Without storage the window cannot be remembered; the grace period
          // below still stops a reload loop from being invisible.
        }
        window.location.reload()
        // Give the reload its moment. If the browser deferred it (an unfocused
        // tab does), fall through and let the boundary say so.
        await new Promise((resolve) => window.setTimeout(resolve, RELOAD_GRACE_MS))
      }
      throw error
    }
  })
}

const AppShell = lazyRoute(() => import('@/components/layout/app-shell').then((m) => ({ default: m.AppShell })))
const ClientsRoute = lazyRoute(() => import('@/routes/clients'))
const EngagementsRoute = lazyRoute(() => import('@/routes/engagements'))
const DocumentsRoute = lazyRoute(() => import('@/routes/documents'))
const GeneratedDocumentRoute = lazyRoute(() => import('@/routes/generated-document'))
const TemplatesRoute = lazyRoute(() => import('@/routes/templates'))
const TemplateEditorRoute = lazyRoute(() => import('@/routes/template-editor'))
const PeopleRoute = lazyRoute(() => import('@/routes/people'))
const TeamsRoute = lazyRoute(() => import('@/routes/teams'))
const RateCardsRoute = lazyRoute(() => import('@/routes/rate-cards'))
const HomeRoute = lazyRoute(() => import('@/routes/home'))
// Dev builds only: the constant folds away and the chunk never ships.
const DevShowcaseRoute = import.meta.env.DEV ? lazyRoute(() => import('@/routes/dev-showcase')) : null

export default function App() {
  return (
    <BrowserRouter>
      {/* The sign-in path's one spinner. */}
      <Suspense fallback={<ScreenLoading />}>
      <Routes>
        <Route path="/sign-in" element={<SignInRoute />} />
        <Route path="/forgot-password" element={<ForgotPasswordRoute />} />
        {/* Where reset and invite emails land: spends the token only on a press,
            so mail scanners that open links cannot use it up first. */}
        <Route path="/auth/confirm" element={<AuthConfirmRoute />} />
        <Route element={<RequireAuth />}>
          {/* Full-screen, no shell: where invites and resets set a password. */}
          <Route path="/set-password" element={<SetPasswordRoute />} />
          {/* Mandatory MFA: every user reaches AAL2 (register an authenticator or
              pass the code challenge) before the app shell renders. */}
          <Route element={<MfaGate />}>
          <Route element={<AppShell />}>
            <Route index element={<LandingRedirect />} />
            <Route path="/home" element={<HomeRoute />} />
            {DevShowcaseRoute && <Route path="/dev/showcase" element={<DevShowcaseRoute />} />}
            {/* Each page sits behind its entity's Read, so a direct link a user
                lacks bounces home rather than rendering a wall of 403s. */}
            <Route element={<RequirePermission entity="Clients" />}>
              {/* Both depths render the same component, which reads the
                  params, so a refresh keeps the exact place. */}
              <Route path="/clients" element={<ClientsRoute />} />
              <Route path="/clients/:clientId" element={<ClientsRoute />} />
            </Route>
            <Route element={<RequirePermission entity="Engagements" />}>
              <Route path="/engagements" element={<EngagementsRoute />} />
            </Route>
            <Route element={<RequirePermission entity="Templates" />}>
              <Route path="/templates" element={<TemplatesRoute />} />
              <Route path="/templates/:templateId" element={<TemplateEditorRoute />} />
            </Route>
            <Route element={<RequirePermission entity="Documents" />}>
              <Route path="/documents" element={<DocumentsRoute />} />
              <Route path="/documents/:documentId" element={<GeneratedDocumentRoute />} />
            </Route>
            <Route element={<RequirePermission entity="Users" />}>
              <Route path="/users" element={<PeopleRoute />} />
            </Route>
            {/* Everyone reads the teams they are in. */}
            <Route path="/teams" element={<TeamsRoute />} />
            <Route element={<RequirePermission entity="Rate Cards" />}>
              <Route path="/rate-cards" element={<RateCardsRoute />} />
            </Route>
            {/* Old links, and any role that still lands here, go to the landing
                redirect rather than a dead end. */}
            <Route path="/access-roles" element={<Navigate to="/" replace />} />
          </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
