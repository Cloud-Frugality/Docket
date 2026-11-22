import type { MouseEvent } from 'react'
import { ChevronsUpDown, UsersRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { OVERLAY_SURFACE } from '@/components/shared/dialog-form'
import { ALL_TEAMS, useCurrentTeam } from '@/context/team-context'

// The single-select twin of the multi-select's menu rows: the chosen row takes
// the accent fill and the inset primary bar on its left.
const MENU_ITEM = cn(
  'text-body py-2 pl-3',
  'before:absolute before:inset-y-2 before:left-1 before:w-0.5 before:rounded-full before:bg-transparent',
  'data-[state=checked]:bg-accent data-[state=checked]:text-accent-foreground data-[state=checked]:before:bg-primary',
)

/**
 * The team switcher at the top of the rail. It changes where new things are
 * created and what lists show first, never what anyone may see. Takes the
 * rail's row recipes from AppShell so it can't drift from the rows beneath.
 */
export function TeamSwitcher({
  expanded,
  rowClass,
  iconSlotClass,
  iconClass,
  iconStroke,
  labelClass,
}: {
  expanded: boolean
  rowClass: string
  iconSlotClass: string
  iconClass: string
  iconStroke: number
  labelClass: string
}) {
  const { teams, allOffered, currentTeamId, currentTeam, setCurrentTeamId, isLoading } = useCurrentTeam()
  const label = isLoading
    ? 'Loading Teams'
    : currentTeamId === ALL_TEAMS
      ? 'All Teams'
      : (currentTeam?.name ?? 'No Team')
  const noChoice = teams.length === 0 || (teams.length === 1 && !allOffered)

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild disabled={isLoading || noChoice}>
            <button
              type="button"
              aria-label={`Current team: ${label}`}
              // A mouse click leaves focus on the trigger, which would bring
              // its tooltip back once the menu closes.
              onPointerUp={(e: MouseEvent<HTMLButtonElement>) => e.currentTarget.blur()}
              // Outlined like a field, so it reads as something to pick from.
              className={cn(rowClass, 'w-full border border-input hover:border-input-hover disabled:opacity-50')}
            >
              <span className={iconSlotClass}>
                <UsersRound size={20} strokeWidth={iconStroke} className={iconClass} />
              </span>
              <span className={cn(labelClass, 'flex w-[141px] items-center justify-between gap-2')}>
                <span className="truncate">{label}</span>
                {!noChoice && <ChevronsUpDown size={14} strokeWidth={iconStroke} className="shrink-0" />}
              </span>
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        {!expanded && <TooltipContent side="right">{label}</TooltipContent>}
      </Tooltip>
      <DropdownMenuContent side="right" align="start" className={cn('w-60 p-1', OVERLAY_SURFACE)}>
        <DropdownMenuLabel className="px-2 pt-2 pb-1 text-eyebrow font-normal tracking-wide text-muted-foreground uppercase">
          Current Team
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={currentTeamId ?? ''} onValueChange={setCurrentTeamId}>
          {allOffered && (
            <>
              <DropdownMenuRadioItem value={ALL_TEAMS} className={MENU_ITEM}>
                All Teams
              </DropdownMenuRadioItem>
              {teams.length > 0 && <DropdownMenuSeparator />}
            </>
          )}
          {teams.map((team) => (
            <DropdownMenuRadioItem key={team.id} value={team.id} className={MENU_ITEM}>
              <span className="truncate">{team.name}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
