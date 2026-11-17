import { CirclePause, CirclePlay, LockKeyholeOpen, Trash2 } from 'lucide-react'
import { cardTransitionName } from '@/lib/view-transition'
import { formatInstantDate } from '@/lib/format'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { CardHeaderButton, EntityCard, useCardConfirm } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { StatusDot } from '@/components/shared/status-dot'
import type { Person } from '@/types/entities'

export function PersonCard({
  person,
  roleNames,
  selected,
  onSelectedChange,
  onOpen,
  onResetMfa,
  onToggleDisabled,
  onDelete,
  removing,
  enterDelayMs,
}: {
  person: Person
  /** Their access roles, by name. */
  roleNames: string
  selected: boolean
  onSelectedChange: (selected: boolean) => void
  /** Opens the person drawer from a click on the card. The header tick selects. */
  onOpen?: () => void
  /** Clears their authenticator so they re-enrol on next sign-in. Only passed
   *  to a Users & Access Roles writer. */
  onResetMfa?: () => void
  onToggleDisabled?: (next: boolean) => void
  onDelete?: () => void
  removing?: boolean
  /** The infinite-scroll entrance delay (use-infinite-list.ts). */
  enterDelayMs?: number
}) {
  const disabled = person.status === 'disabled'
  const fullName = `${person.firstName} ${person.lastName}`.trim()
  const { confirm, setConfirm, shown } = useCardConfirm()

  return (
    <>
      <EntityCard
        enterDelayMs={enterDelayMs}
        transitionName={cardTransitionName(person.id)}
        selected={selected}
        exiting={removing}
        onClick={onOpen}
        // Hover restores full strength, so a disabled card stays readable.
        dimmed={disabled}
        className="text-foreground"
      >
        <EntityCard.Header
          title=""
          checked={selected}
          onCheckedChange={onSelectedChange}
          leading={
            <span className="flex shrink-0 items-center gap-2">
              {onResetMfa && (
                <CardHeaderButton icon={LockKeyholeOpen} label={`Reset MFA for ${fullName}`} onClick={onResetMfa} />
              )}
              {onToggleDisabled && (
                <CardHeaderButton
                  // Only disabling confirms. Enabling is the safe direction.
                  icon={disabled ? CirclePlay : CirclePause}
                  label={disabled ? `Enable ${fullName}` : `Disable ${fullName}`}
                  onClick={() => (disabled ? onToggleDisabled(false) : setConfirm('disable'))}
                />
              )}
              {onDelete && (
                <CardHeaderButton icon={Trash2} label={`Delete ${fullName}`} onClick={() => setConfirm('delete')} danger />
              )}
            </span>
          }
        />

        <div className="-mx-4 truncate border-y border-border bg-surface-raised px-4 py-2 text-label">
          {fullName}
        </div>

        <div className="-mx-4 -mt-3 -mb-4 flex flex-col divide-y divide-border text-label">
          <PersonRow label="Role">
            <span title={roleNames || undefined}>{roleNames || '-'}</span>
          </PersonRow>
          <PersonRow label="Last Active">{person.lastSignInAtUtc ? formatInstantDate(person.lastSignInAtUtc) : 'Never'}</PersonRow>
          <div className="grid min-h-8 grid-cols-2 items-center bg-surface-raised py-2">
            <span className="flex items-center justify-center gap-1.5 px-2">
              {/* Empty alt: the country code alongside already carries the meaning. */}
              {person.countryCode && <img src={`/flags/${person.countryCode}.png`} alt="" loading="lazy" className="size-4 shrink-0" />}
              {person.countryCode || '-'}
            </span>
            <span className="flex justify-center px-2">
              <StatusDot tone={disabled ? 'neutral' : 'success'} label={disabled ? 'Disabled' : 'Active'} />
            </span>
          </div>
        </div>
      </EntityCard>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={shown === 'disable' ? 'Disable' : 'Delete'}
        message={
          shown === 'disable'
            ? `Disable ${fullName}? They will not be able to sign in until enabled again.`
            : `Delete ${fullName}? Their login is removed. This can't be undone.`
        }
        confirmLabel={shown === 'disable' ? 'Disable' : 'Delete'}
        onConfirm={() => {
          if (confirm === 'delete') onDelete?.()
          if (confirm === 'disable') onToggleDisabled?.(true)
          setConfirm(null)
        }}
      />
    </>
  )
}

// Every row shares the same grid so the labels line up.
function PersonRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <FieldRow label={label} cols="grid-cols-[96px_1fr]" align="left" dense labelClassName="whitespace-nowrap" valueClassName="bg-card pl-4 truncate">
      {children}
    </FieldRow>
  )
}
