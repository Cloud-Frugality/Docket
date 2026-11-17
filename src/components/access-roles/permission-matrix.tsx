import { cn } from '@/lib/utils'
import { TickSelect } from '@/components/shared/tick-select'
import {
  ACCESS_ACTIONS,
  ACCESS_ENTITIES,
  ACCESS_NO_OWN_ENTITIES,
  ACCESS_READONLY_ENTITIES,
  type AccessAction,
} from '@/lib/constants'
import type { AccessRole } from '@/lib/api/access-roles'
import { entityOn } from '@/lib/org-modules'
import { useOrgModules } from '@/hooks/use-org-locale'
import { tr } from '@/lib/terms'

// Shared by the roles drawer and the create dialog, so the two can't drift apart.

/** A role's action levels per entity, keyed by entity name. */
export type Levels = Record<string, Record<AccessAction, number>>

const ACTION_LABEL: Record<AccessAction, string> = { read: 'Read', write: 'Write', delete: 'Delete' }

// The stored name stays; this is only how the row reads, so it isn't taken
// for the Users row.
const ENTITY_LABEL: Record<string, string> = { 'Users & Access Roles': 'Access Roles' }
const labelOf = (entity: string) => ENTITY_LABEL[entity] ?? tr(entity)


// None is neither ticked. Clicking the active tick again clears back to None.
const SCOPES = [
  { value: 1, label: 'Own' },
  { value: 2, label: 'All' },
] as const

const TH = 'border border-border bg-card px-2 py-1.5 text-eyebrow font-normal tracking-wide text-foreground'
const TD = 'border border-border px-2 align-middle text-label text-foreground'

export function emptyLevels(): Levels {
  const levels: Levels = {}
  for (const entity of ACCESS_ENTITIES) levels[entity] = { read: 0, write: 0, delete: 0 }
  return levels
}

export function levelsOf(role?: AccessRole): Levels {
  const levels = emptyLevels()
  for (const p of role?.permissions ?? []) {
    if (!levels[p.entity]) continue
    levels[p.entity] = { read: p.readLevel, write: p.writeLevel, delete: p.deleteLevel }
  }
  return levels
}

/**
 * One row per entity; each action offers an Own and an All tick (None = neither).
 * Read-only entities grey their non-read cells, and entities with nothing to
 * resolve ownership through dash their Own cell rather than offering a tick that
 * would do nothing.
 *
 * `readOnly` dims the ticks as well as disabling them, so it's clear the grid
 * is locked before anyone clicks.
 */
export function PermissionMatrix({
  levels,
  onChange,
  readOnly = false,
}: {
  levels: Levels
  onChange?: (entity: string, action: AccessAction, value: number) => void
  readOnly?: boolean
}) {
  // A switched-off entity has no row; what a role holds for it is kept.
  const modules = useOrgModules()
  // Sorted on a copy: ACCESS_ENTITIES is mirrored by the server and drift-tested,
  // so its order is left alone. Sorted here, since a row's name can be the organisation's.
  const rows = [...ACCESS_ENTITIES].filter((entity) => entityOn(entity, modules)).sort((a, b) => labelOf(a).localeCompare(labelOf(b)))
  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          <th className={cn(TH, 'w-[168px] text-left')} rowSpan={2}>
            Entity
          </th>
          {ACCESS_ACTIONS.map((action) => (
            <th key={action} className={cn(TH, 'text-center')} colSpan={2}>
              {ACTION_LABEL[action]}
            </th>
          ))}
        </tr>
        <tr>
          {ACCESS_ACTIONS.map((action) =>
            SCOPES.map((s) => (
              <th key={action + s.label} className={cn(TH, 'text-center')}>
                {s.label}
              </th>
            )),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((entity) => {
          const entityReadOnly = ACCESS_READONLY_ENTITIES.includes(entity)
          // Own resolves to records a caller owns; these have nothing to resolve
          // through, so the cell is dashed rather than offering a dead tick.
          const noOwn = ACCESS_NO_OWN_ENTITIES.includes(entity)
          return (
            <tr key={entity} className="bg-background">
              <td className={cn(TD, 'py-2 text-left')}>{labelOf(entity)}</td>
              {ACCESS_ACTIONS.map((action) => {
                const disabledForAction = entityReadOnly && action !== 'read'
                const value = levels[entity][action]
                return SCOPES.map((s) => {
                  const dead = disabledForAction || (noOwn && s.value === 1)
                  return (
                  <td
                    key={action + s.label}
                    className={cn(
                      TD,
                      'py-2 text-center',
                      // The whole cell is the click target, so it shows on hover
                      // while editing.
                      !readOnly && !dead && 'transition-colors hover:bg-row-hover',
                    )}
                  >
                    {dead ? (
                      <span className="text-muted-foreground">-</span>
                    ) : (
                      <TickSelect
                        role="radio"
                        checked={value === s.value}
                        disabled={readOnly}
                        onSelect={() => onChange?.(entity, action, value === s.value ? 0 : s.value)}
                        label={`${labelOf(entity)}, ${ACTION_LABEL[action]}: ${s.label}`}
                        className={cn('mx-auto', readOnly && 'opacity-60')}
                      />
                    )}
                  </td>
                  )
                })
              })}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
