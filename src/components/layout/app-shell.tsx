import { Suspense, useEffect, useRef, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react'
import { notifyError } from '@/lib/notify'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Bell, MessageSquareText, Settings, Building2, ChartCandlestick, ChevronDown, ChevronRight, House, LockKeyhole, PanelRightClose, PanelRightOpen, Moon, Route, ShieldCheck, ShieldUser, Sun, BriefcaseBusiness, FolderOpen, LayoutTemplate, UsersRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/context/auth-context'
import { startPreferenceSync, stopPreferenceSync } from '@/lib/preference-sync'
import { useTheme } from '@/context/theme-context'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { FeedbackDrawer } from '@/components/feedback/feedback-drawer'
import { RoadmapDrawer } from '@/components/features/roadmap-drawer'
import { NotificationsDrawer } from '@/components/layout/notifications-drawer'
import { TeamSwitcher } from '@/components/layout/team-switcher'
import { TeamProvider } from '@/context/team-context'
import { SettingsDrawer } from '@/components/layout/settings-drawer'
import { PrivacyDrawer } from '@/components/shared/privacy-drawer'
import { consentDecided } from '@/lib/storage-consent'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CrashProbe, ErrorBoundary } from '@/components/shared/error-boundary'
import { PageLoading } from '@/components/shared/page-loading'
import { useFeatureRequests } from '@/hooks/use-feature-requests'
import { usePermissions } from '@/hooks/use-permissions'
import { useRateCardSummaries } from '@/hooks/use-rate-cards'
import { useTeamsOverview } from '@/hooks/use-teams'
import { expiringRateCards } from '@/lib/rate-cards'
import { localIsoDate } from '@/lib/format'
import { useRealtimeInvalidation } from '@/hooks/use-realtime-invalidation'
import { noteRender } from '@/lib/diagnostics'
import { SLIDE_MS } from '@/lib/constants'
import { tr } from '@/lib/terms'

// The rail's destinations. Section folding only applies while the rail is
// expanded; collapsed, every icon shows. Each item names the entity whose Read
// it needs.
const NAV_SECTIONS = [
  {
    label: 'Management',
    items: [
      // Readable by everyone.
      { to: '/home', label: 'Home', icon: House },
      { to: '/clients', label: 'Client Management', icon: Building2, entity: 'Clients' },
      { to: '/engagements', label: 'Engagement Management', icon: BriefcaseBusiness, entity: 'Engagements' },
      { to: '/templates', label: 'Templates', icon: LayoutTemplate, entity: 'Templates' },
      { to: '/documents', label: 'Documents', icon: FolderOpen, entity: 'Documents' },
      { to: '/rate-cards', label: 'Rate Cards', icon: ChartCandlestick, entity: 'Rate Cards' },
      { to: '/users', label: 'Users', icon: ShieldUser, entity: 'Users' },
      // Readable by everyone: each person sees the teams they are in.
      { to: '/teams', label: 'Teams', icon: UsersRound },
    ],
  },
] as const

// Administration opens drawers rather than pages, so it sits outside
// NAV_SECTIONS and renders on its own below.
const ACCESS_ENTITY = 'Users & Access Roles'


// relative + a before-bar that only colours when active: the primary vertical
// rule on the left marks the current page, matching the primary-button blue
// and the "selected" bar the dropdowns use. Geometry lives here (transparent)
// so only the fill toggles — no layout shift between states.
const ITEM_BASE = cn(
  'relative flex h-row items-center gap-3 rounded-md text-label transition-colors',
  'before:absolute before:left-0 before:inset-y-2 before:w-[3px] before:rounded-full before:bg-transparent before:transition-colors',
)

// NavLink's className must stay a plain string, never the ({ isActive }) => ... form.
// TooltipTrigger `asChild` merges the child's className through Radix's Slot, which
// runs it via clsx — and clsx silently drops functions. The link would end up with
// no classes at all: no `flex`, so the icon span (block-level) takes its own line and
// the label falls beneath it. NavLink sets aria-current="page" when active, so the
// active state is expressed as a variant instead. Hover is gated on :not(...) so it
// can't out-rank the active fill on a source-order tie.
const ITEM_ACTIVE = 'aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-sidebar-accent-foreground aria-[current=page]:before:bg-primary'
const ITEM_HOVER = 'not-aria-[current=page]:hover:bg-sidebar-accent/60'
// Sits a shade below the section header's full-strength text (see SectionHeader),
// so the header reads as the label and the destinations beneath it as content.
// Only on non-active rows — the active fill already carries its own contrast.
const ITEM_DIM_TEXT = 'not-aria-[current=page]:text-sidebar-foreground/80'

// The icon lives in a fixed slot rather than being positioned by the item's padding.
// Its width is coupled to the collapsed rail: 60px rail − the list's px-2 (16px)
// leaves exactly 44px, so w-11 fills the collapsed row and the icon centres on the
// rail. Expanded, the slot keeps its box and the label flows after it — so the icon
// occupies the same pixels in both states. Change the collapsed width and this must
// track it, or the icon drifts off the rail's centre line.
//   - h-row (the row's full height) pins the icon's vertical centre. Without it the
//     slot shrink-wraps the 20px icon and the row's cross-axis size is set by the
//     tallest child, letting the label nudge the icon down when it appears.
//   - shrink-0 on both stops flex squashing the icon into a sliver.
const ICON_SLOT = 'flex h-row w-11 shrink-0 items-center justify-center'
const ICON_STROKE = 1.25
const ICON_CLASS = 'shrink-0 text-sidebar-foreground'

// Whether the Feature Roadmap shows on the rail. Hidden for now; flip this to
// bring it back.
const ROADMAP_ON_RAIL = false

export function AppShell() {
  const [expanded, setExpanded] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  // Which NAV_SECTIONS labels are folded shut. Only consulted while the rail
  // is expanded — see NAV_SECTIONS' comment.
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set())
  const [loggingOut, setLoggingOut] = useState(false)
  // Sign Out sits in the same rail as the nav destinations, so a stray click
  // would drop the session — confirm first, like the card actions do.
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [roadmapOpen, setRoadmapOpen] = useState(false)
  // The Access group starts open so administration is one click away.
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  // The opening ask, once per browser. Read at mount rather than watched: a
  // choice made in another tab should not yank a panel away mid-sentence here.
  const [askConsent, setAskConsent] = useState(() => !consentDecided())
  const navigate = useNavigate()
  const { signOut, session } = useAuth()
  // The account's view preferences are fetched into the local copy. The page
  // renders at once on what this machine holds, and a layout arranged on
  // another machine arrives a moment later.
  const userId = session?.user.id ?? null
  useEffect(() => {
    if (!userId) return
    void startPreferenceSync(userId)
    return () => stopPreferenceSync()
  }, [userId])
  const { theme, setTheme } = useTheme()
  // Locks destinations and actions the user can't reach. Courtesy only:
  // the edge functions re-check every call.
  const { can, isResolved: permissionsResolved } = usePermissions()
  // The Roadmap button only appears once something has been requested. Only
  // read while the button can exist, so a switched-off board costs nothing.
  const featureRequests = useFeatureRequests(undefined, ROADMAP_ON_RAIL && can('Feature Requests', 'read'))
  const hasFeatureRequests = (featureRequests.data?.length ?? 0) > 0
  // Rate cards about to lapse with no successor. The count reuses
  // the same helper the Users page banner does, so the two never disagree.
  const rateCardsGrant = can('Rate Cards', 'read')
  // Not before the grant is known: can() says yes while my-access is in
  // flight, and these reads would collect a 403 for most people.
  const rateCards = useRateCardSummaries(permissionsResolved && rateCardsGrant)
  const expiringCards = rateCardsGrant
    ? expiringRateCards(rateCards.data ?? [], localIsoDate()).length
    : 0

  // The same read the team switcher makes, so it costs nothing extra.
  const teamsOverview = useTeamsOverview(permissionsResolved).data
  const globalAdmin = teamsOverview?.isGlobalAdmin ?? false

  // Keys the route error boundary: navigating to another page resets a caught
  // crash, so one broken page never traps the session.
  const location = useLocation()
  // Another user's save reaches this session as a refetch.
  useRealtimeInvalidation()

  // Play the exit animations first, since signing out unmounts this shell. The
  // delay must outlast the 300ms slide and fade. Awaited, because the fade is
  // forwards-filled and a failed sign-out would leave the UI invisible.
  async function handleSignOut() {
    setConfirmSignOut(false)
    setLoggingOut(true)
    await new Promise((resolve) => window.setTimeout(resolve, SLIDE_MS))
    try {
      await signOut()
    } catch {
      setLoggingOut(false)
      notifyError('Unable to sign out. Please try again.')
    }
  }

  // Expanded, the rail floats over the page — a click anywhere outside it
  // collapses it, so the button needn't be hit to close. pointerdown (not
  // click) so it closes as the interaction begins and the same gesture still
  // reaches whatever was clicked; only armed while expanded.
  useEffect(() => {
    if (!expanded) return
    function onPointerDown(e: PointerEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setExpanded(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [expanded])

  function toggleSection(label: string) {
    setCollapsedSections((prev) => {
      const next = new Set(prev)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  }

  return (
    // overflow-x-clip, not -hidden: `hidden` on one axis forces the other to
    // compute as `auto`, turning the shell into a scroll container and breaking
    // the sticky headers inside it. `clip` is exempt from that rule.
    // The current team is a context every page can read.
    <TeamProvider>
    <div className="flex min-h-svh overflow-x-clip bg-background text-foreground">
      {/* The rail's permanent 60px column. The rail is fixed and expands over
          this, while <main> slides right by the same amount — so the page moves
          aside rather than being covered, and never reflows. */}
      <div className="w-[60px] shrink-0" />
      <nav
        ref={navRef}
        className={cn(
          // overflow-hidden matters: labels are always in the DOM (see RailLabel)
          // and are revealed by the width animation. Without the clip they would
          // paint over the page content mid-transition.
          // fixed (not sticky) so the expanded panel floats above the page rather
          // than taking layout width from it; z-40 keeps it under dialogs (z-50).
          'fixed top-0 left-0 z-40 h-svh',
          'flex flex-col justify-between overflow-hidden border-r border-sidebar-border bg-sidebar py-3 text-sidebar-foreground transition-[width] duration-150',
          // No shadow: the page moves aside for the rail rather than being covered
          // by it.
          expanded ? 'w-[235px]' : 'w-[60px]',
          // Slide in from the left on mount (after sign-in); slide back out on
          // sign-out. -64 (16rem = 256px) clears the widest rail state (235px).
          loggingOut
            ? 'animate-out slide-out-to-left-64 fill-mode-forwards duration-300 ease-in'
            : 'animate-in slide-in-from-left-64 duration-300 ease-out',
        )}
      >
        <div>
          <div className="flex flex-col gap-2 px-2">
            <RailToggle expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
            {/* The team switcher sits at the top of the rail. */}
            <TeamSwitcher
              expanded={expanded}
              rowClass={cn(ITEM_BASE, ITEM_HOVER)}
              iconSlotClass={ICON_SLOT}
              iconClass={ICON_CLASS}
              iconStroke={ICON_STROKE}
              labelClass={cn(RAIL_LABEL, labelFade(expanded))}
            />
          </div>
          <div className="mx-2 my-3 border-t border-border" />
          <div className="flex flex-col gap-2 px-2">
            {/* Nothing until permissions load: can() answers true while they
                are in flight, so the rail would paint every destination and
                then take some away. */}
            {permissionsResolved && NAV_SECTIONS.map((section) => {
              // Hide destinations the user can't read; a section with none left
              // drops its header too, so the rail shows only what they can
              // reach. A page you cannot open is not worth a locked row.
              const items = section.items.filter((item) => !('entity' in item) || can(item.entity, 'read'))
              if (items.length === 0) return null
              const open = !collapsedSections.has(section.label)
              return (
                <div key={section.label}>
                  <SectionHeader
                    label={section.label}
                    open={open}
                    expanded={expanded}
                    onToggle={() => toggleSection(section.label)}
                  />
                  {(!expanded || open) && (
                    <ul className="flex flex-col gap-2">
                      {items.map((item) => (
                        <li key={item.to}>
                          <RailItem {...item} label={tr(item.label)} expanded={expanded} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}

          </div>
        </div>

        <div>
          {/* Utility actions sit below their own divider, clear of Sign Out. */}
          <div className="mx-2 my-3 border-t border-border" />
          <ul className="flex flex-col gap-2 px-2">
            {/* The notification centre: everything waiting on you, one row per
                source. */}
            {rateCardsGrant && (
              <li>
                <RailButton
                  icon={Bell}
                  label="Notifications"
                  expanded={expanded}
                  badge={expiringCards}
                  onClick={() => setNotificationsOpen(true)}
                />
              </li>
            )}
            {/* One Settings door: a new setting is a row in its drawer, not
                another rail button. */}
            {/* Absent for someone with no section to open. */}
            {(globalAdmin || can(ACCESS_ENTITY, 'read')) && (
              <li>
                <RailButton
                  icon={Settings}
                  label="Settings"
                  expanded={expanded}
                  onClick={() => setSettingsOpen(true)}
                />
              </li>
            )}
            {/* About your own browser, not the organisation, so it sits with the theme. */}
            <li>
              <RailButton icon={ShieldCheck} label="Privacy and Storage" expanded={expanded} onClick={() => setPrivacyOpen(true)} />
            </li>
            {/* Names the theme it switches to, so the label is the action
                rather than a status. */}
            <li>
              <RailButton
                icon={theme === 'dark' ? Sun : Moon}
                label={theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
                expanded={expanded}
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              />
            </li>
            {(can('Bug Reports', 'write') || can('Feature Requests', 'write')) && (
              <li>
                <RailButton icon={MessageSquareText} label="Feedback" expanded={expanded} onClick={() => setFeedbackOpen(true)} />
              </li>
            )}
            {/* The roadmap opens in a drawer, so it's a button rather than a
                NavLink. Hidden until something has been requested, and off
                the rail for now (ROADMAP_ON_RAIL). */}
            {ROADMAP_ON_RAIL && hasFeatureRequests && can('Feature Requests', 'read') && (
              <li>
                <RailButton icon={Route} label="Feature Roadmap" expanded={expanded} onClick={() => setRoadmapOpen(true)} />
              </li>
            )}
          </ul>
          <div className="mx-2 my-3 border-t border-border" />
          <ul className="flex flex-col gap-2 px-2">
            <li>
              <RailButton
                icon={LockKeyhole}
                label="Sign Out"
                expanded={expanded}
                onClick={() => setConfirmSignOut(true)}
              />
            </li>
          </ul>
        </div>
      </nav>

      <main
        className={cn(
          'scrollbar-slim min-w-0 flex-1 overflow-y-auto px-6 py-6',
          // Slide, don't shrink: translating leaves the layout box untouched, so
          // nothing inside re-flows or re-wraps — the page just moves aside and
          // its right edge is clipped by the shell. 175px = the rail's 235
          // expanded minus the 60 it always occupies, and duration-150 matches
          // the rail's width transition so the two move as one.
          'transition-transform duration-150',
          expanded && 'translate-x-[175px]',
          // Fade the page (and its cards) out alongside the rail on sign-out.
          loggingOut && 'animate-out fade-out-0 fill-mode-forwards duration-300 ease-in',
        )}
      >
        {/* A render crash unmounts only the page, so the rail and dialogs
            stay alive. Navigating elsewhere resets the boundary. Test with
            ?crash=1. */}
        <ErrorBoundary key={location.pathname}>
          <CrashProbe />
          <RenderProbe path={location.pathname} />
          {/* The page's own Suspense boundary. App.tsx's sits above Routes, so
              without this a loading page would replace the rail too. */}
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>

      <FeedbackDrawer
        open={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        canLogBug={can('Bug Reports', 'write')}
        canRequestFeature={can('Feature Requests', 'write')}
      />
      <RoadmapDrawer open={roadmapOpen} onOpenChange={setRoadmapOpen} />
      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        globalAdmin={globalAdmin}
        canReadRoles={can(ACCESS_ENTITY, 'read')}
      />
      {/* Two mounts, one surface: the opening ask cannot be dismissed and has
          no Cancel, where the Settings row is an ordinary revisit. */}
      <PrivacyDrawer open={privacyOpen} onOpenChange={setPrivacyOpen} />
      <PrivacyDrawer open={askConsent} onOpenChange={() => setAskConsent(false)} firstRun />
      <NotificationsDrawer
        open={notificationsOpen}
        onOpenChange={setNotificationsOpen}
        rows={[
          ...(rateCardsGrant
            ? [{
              key: 'rate-cards',
              icon: ChartCandlestick,
              label: 'Expiring Rate Cards',
              hint: 'Active cards lapsing soon with no successor.',
              count: expiringCards,
              onOpen: () => {
                setNotificationsOpen(false)
                navigate('/rate-cards')
              },
            }]
            : []),
        ]}
      />

      <ConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        title="Sign Out"
        message="Sign out of the portal? You'll need to sign in again to get back to your workspace."
        confirmLabel="Sign Out"
        onConfirm={handleSignOut}
      />
    </div>
    </TeamProvider>
  )
}

type RailIcon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>

// Fade stagger shared by every piece of rail text, deliberately out of step
// with the rail's 150ms width transition: closing, text vanishes in 75ms —
// before the rail has narrowed enough to clip it. Opening, it waits out most
// of the width transition (delay-100) and fades in over what's left, only
// appearing once there's room for it.
function labelFade(expanded: boolean) {
  return expanded ? 'opacity-100 duration-150 delay-100' : 'opacity-0 duration-75'
}

// Always in the DOM and faded rather than mounted, so the row never reflows
// and links keep their accessible name. Absolutely positioned (left-14 is the
// icon slot plus gap-3) so the width transition can't squeeze the text; a row
// that indents its icon slot must pass a matching left-* override.
const RAIL_LABEL = 'absolute top-1/2 left-14 -translate-y-1/2 leading-none whitespace-nowrap transition-opacity'

function RailLabel({
  expanded,
  className,
  children,
}: {
  expanded: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        RAIL_LABEL,
        labelFade(expanded),
        className,
      )}
    >
      {children}
    </span>
  )
}

// Radix reopens a tooltip when its trigger takes focus — so clicking a rail
// item navigates and keeps focus, leaving the tooltip up with no hover. Blur
// the trigger after a mouse click (detail > 0) so it can't; a keyboard
// activation (detail 0) keeps focus and its tooltip, which is the point there.
const blurOnMouseClick = (e: MouseEvent<HTMLElement>) => {
  if (e.detail > 0) e.currentTarget.blur()
}

// Collapsed items get a tooltip, since the label is invisible. The Tooltip wrapper
// stays mounted in both states and only its content is dropped — swapping the
// element type here would remount the row on every toggle, flashing its layout.
function withTooltip(content: ReactNode, label: string, expanded: boolean) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{content}</TooltipTrigger>
      {!expanded && <TooltipContent side="right">{label}</TooltipContent>}
    </Tooltip>
  )
}

function RailToggle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  // Two buttons pinned where the toggle sits in each state, crossfading rather
  // than one button sliding across (which read as a spin). Only the visible
  // one is live; the hidden one is out of the tab order and hidden from
  // assistive tech.
  return (
    <div className="relative h-row w-full">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand Menu"
            aria-expanded={expanded}
            aria-hidden={expanded || undefined}
            tabIndex={expanded ? -1 : undefined}
            className={cn(
              ICON_SLOT,
              ITEM_HOVER,
              'absolute top-0 left-0 rounded-md transition-opacity duration-150',
              expanded && 'pointer-events-none opacity-0',
            )}
          >
            <PanelRightClose size={20} strokeWidth={ICON_STROKE} className={ICON_CLASS} />
          </button>
        </TooltipTrigger>
        {!expanded && <TooltipContent side="right">Expand Menu</TooltipContent>}
      </Tooltip>
      <button
        type="button"
        onClick={onToggle}
        aria-label="Collapse Menu"
        aria-expanded={expanded}
        aria-hidden={!expanded || undefined}
        tabIndex={expanded ? undefined : -1}
        className={cn(
          ICON_SLOT,
          ITEM_HOVER,
          'absolute top-0 right-0 rounded-md transition-opacity duration-150',
          !expanded && 'pointer-events-none opacity-0',
        )}
      >
        <PanelRightOpen size={20} strokeWidth={ICON_STROKE} className={ICON_CLASS} />
      </button>
    </div>
  )
}

// A collapsible group header for the expanded rail. It stays mounted while
// collapsed and animates to h-0, because unmounting it made the rows beneath
// jump the instant the rail toggled.
function SectionHeader({
  label,
  open,
  expanded,
  onToggle,
}: {
  label: string
  open: boolean
  expanded: boolean
  onToggle: () => void
}) {
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      tabIndex={expanded ? undefined : -1}
      className={cn(
        'flex w-full items-center overflow-hidden rounded-md px-2 transition-[height,background-color] duration-150 hover:bg-sidebar-accent/60',
        expanded ? 'h-8' : 'h-0',
      )}
    >
      <span
        className={cn(
          'flex w-full items-center justify-between text-label tracking-wide text-sidebar-foreground uppercase transition-opacity',
          labelFade(expanded),
        )}
      >
        <span className="whitespace-nowrap">{label}</span>
        <Chevron size={14} strokeWidth={ICON_STROKE} className="shrink-0" />
      </span>
    </button>
  )
}

function RailItem({
  to,
  label,
  icon: Icon,
  expanded,
  badge,
}: {
  to: string
  label: string
  icon: RailIcon
  expanded: boolean
  /** Same chip as RailButton: a count that must survive the collapsed rail. */
  badge?: number
}) {
  return withTooltip(
    // Expanded, destinations indent by pl-2 beneath their section header with
    // the label at left-14: the indented slot ends at 52px + a 4px gap. No
    // indent collapsed (the icon must stay centred on the rail); transition-all
    // lets the padding animate with the rail's width so the icon slides rather
    // than jumps.
    <NavLink
      to={to}
      onClick={blurOnMouseClick}
      className={cn(ITEM_BASE, ITEM_ACTIVE, ITEM_HOVER, ITEM_DIM_TEXT, 'transition-all duration-150', expanded && 'pl-2')}
      // No `end`, so /clients/:id still highlights Client Management. Safe
      // because no destination is a segment prefix of another.
    >
      <span className={cn(ICON_SLOT, 'relative')}>
        <Icon size={20} strokeWidth={ICON_STROKE} className={ICON_CLASS} />
        {badge !== undefined && badge > 0 && (
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 flex min-w-4 -translate-y-1/3 translate-x-1/3 items-center justify-center rounded-pill bg-error px-1 text-eyebrow leading-4 text-background tabular-nums"
          >
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </span>
      <RailLabel expanded={expanded} className="left-14">
        {label}
      </RailLabel>
    </NavLink>,
    label,
    expanded,
  )
}

function RailButton({
  icon: Icon,
  label,
  expanded,
  badge,
  onClick,
}: {
  icon: RailIcon
  label: string
  expanded: boolean
  /** An unread count drawn on the icon. Zero draws nothing. */
  badge?: number
  onClick: () => void
}) {
  return withTooltip(
    // Same expanded geometry as RailItem: pl-2 indent, label at the default
    // left-14, padding animating with the rail's width.
    <button
      type="button"
      onClick={(e) => {
        blurOnMouseClick(e)
        onClick()
      }}
      className={cn(ITEM_BASE, ITEM_HOVER, 'w-full transition-all duration-150', expanded && 'pl-2')}
    >
      <span className={cn(ICON_SLOT, 'relative')}>
        <Icon size={20} strokeWidth={ICON_STROKE} className={ICON_CLASS} />
        {badge !== undefined && badge > 0 && (
          // On the icon, not the row: the collapsed rail is 60px of icons and
          // the count has to survive there. 9+ rather than a widening pill, so
          // the badge never grows past the glyph it sits on.
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 flex min-w-4 -translate-y-1/3 translate-x-1/3 items-center justify-center rounded-pill bg-error px-1 text-eyebrow leading-4 text-background tabular-nums"
          >
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </span>
      <RailLabel expanded={expanded}>{label}</RailLabel>
    </button>,
    label,
    expanded,
  )
}

// Logs that a routed page actually rendered, so a stalled navigation shows up
// as a NAV line with no RENDER line. Inert unless ?diag=1 is on.
function RenderProbe({ path }: { path: string }) {
  useEffect(() => {
    noteRender(path)
  }, [path])
  return null
}
