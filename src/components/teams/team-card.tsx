import { CirclePause, CirclePlay, PanelRightOpen, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CardHeaderButton, EntityCard, useCardConfirm } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { StatusDot } from '@/components/shared/status-dot'
import { formatInstantDate } from '@/lib/format'
import type { Team } from '@/lib/api/teams'
import { tr } from '@/lib/terms'

/**
 * One team on the Teams page, in the same anatomy as the user cards. An
 * inactive team is dimmed, as a disabled user is.
 */
export function TeamCard({
  team,
  onOpen,
  onToggleActive,
  onDelete,
}: {
  team: Team
  onOpen: () => void
  /** Make inactive (false) or active again (true); absent without the right. */
  onToggleActive?: (active: boolean) => void
  /** Absent without the right. */
  onDelete?: () => void
}) {
  const { confirm, setConfirm, shown } = useCardConfirm()

  return (
    <>
      <EntityCard onClick={onOpen} className="text-foreground" dimmed={!team.isActive}>
        <EntityCard.Header
          title=""
          leading={
            // The order and icons the client and person cards use.
            <span className="flex shrink-0 items-center gap-2">
              {onToggleActive && (
                <CardHeaderButton
                  // Names what the press does. Only making inactive confirms.
                  icon={team.isActive ? CirclePause : CirclePlay}
                  label={team.isActive ? `Make ${team.name} inactive` : `Make ${team.name} active`}
                  onClick={() => (team.isActive ? setConfirm('disable') : onToggleActive(true))}
                />
              )}
              {onDelete && <CardHeaderButton icon={Trash2} label={`Delete ${team.name}`} onClick={() => setConfirm('delete')} danger />}
              <CardHeaderButton icon={PanelRightOpen} label={`Open ${team.name}`} onClick={onOpen} />
            </span>
          }
        />
        {/* The name's own full-bleed row, as on the engagement card. */}
        <div className="-mx-4 truncate border-t border-b border-border bg-surface-raised px-4 py-2 text-label">{team.name}</div>
        <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
          <TeamRow label="Members">{team.memberCount}</TeamRow>
          <TeamRow label="Created">{formatInstantDate(team.createdAtUtc)}</TeamRow>
          <div className="grid min-h-8 grid-cols-2 items-center bg-surface-raised py-2">
            <span className="flex items-center justify-center gap-1.5 px-2">
              {team.countryCode ? (
                <>
                  {/* Empty alt: the code alongside already carries the meaning. */}
                  <img src={`/flags/${team.countryCode}.png`} alt="" loading="lazy" className="size-4 shrink-0" />
                  {team.countryCode}
                </>
              ) : (
                '-'
              )}
            </span>
            <span className="flex justify-center px-2">
              <StatusDot tone={team.isActive ? 'success' : 'neutral'} label={team.isActive ? 'Active' : 'Inactive'} />
            </span>
          </div>
        </div>
      </EntityCard>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={shown === 'disable' ? 'Make Team Inactive' : 'Delete Team'}
        message={
          shown === 'disable'
            ? `Make ${team.name} inactive? ${tr('It leaves the team switcher and is not offered for new engagements or templates. What it owns stays, and you can make it active again.')}`
            : `Delete ${team.name}? Its ${team.memberCount === 1 ? 'member loses' : 'members lose'} the membership. ${tr('A team that owns engagements cannot be deleted.')} This cannot be undone.`
        }
        confirmLabel={shown === 'disable' ? 'Make Inactive' : 'Delete'}
        onConfirm={() => {
          if (confirm === 'delete') onDelete?.()
          if (confirm === 'disable') onToggleActive?.(false)
          setConfirm(null)
        }}
      />
    </>
  )
}

// The same label column as the user cards, so the two grids read alike.
function TeamRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <FieldRow label={label} cols="grid-cols-[96px_1fr]" align="left" dense labelClassName="whitespace-nowrap" valueClassName="bg-card pl-4 truncate">
      {children}
    </FieldRow>
  )
}
