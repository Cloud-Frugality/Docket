import { useState } from 'react'
import { CirclePlus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { SelectField } from '@/components/shared/dialog-form'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { EmptyState } from '@/components/shared/empty-state'
import { PanelSpinner } from '@/components/settings/panel-spinner'
import { useApprovalRuleOptions, useApprovalRules, useSetApprovalRule } from '@/hooks/use-teams'
import type { RuleScope } from '@/lib/api/teams'
import { withPendingRule, type PendingRule } from '@/lib/pending-rules'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import { tr } from '@/lib/terms'

const TILE = 'rounded-card border border-border px-4'
const ROW = 'flex items-center gap-3'
const RAISED = 'bg-surface-raised'

// What a category with no rule here does, per level.
const FALLBACK: Record<RuleScope, string> = {
  team: "Any other category goes to the team's default approvers.",
  client: "These apply to files on this client and on its engagements. Any other category follows the engagement's team.",
  engagement: "These apply to this engagement only. Any other category follows the client's rules, then the team's.",
}
const FROM = { client: 'Set on the client', team: 'Set on the team' } as const

export type { PendingRule }
/** The rules of a record not saved yet. They are kept by the form and saved after it. */
export interface PendingRules {
  rules: PendingRule[]
  onChange: (rules: PendingRule[]) => void
  /** The team and client a new engagement is going on; neither for a new client. */
  teamId: string | null
  clientId: string | null
}

/**
 * Which approver group each document category goes to, for one team, client
 * or engagement. A rule is added or removed on its own; the most specific
 * rule wins, so an engagement shows the ones it falls back to as well.
 */
export function ApprovalRulesEditor({
  scope,
  id,
  open,
  pending,
}: {
  scope: RuleScope
  /** Absent while the record is new, when `pending` holds its rules. */
  id?: string
  open: boolean
  pending?: PendingRules
}) {
  const saved = useApprovalRules(scope, id ?? null, open && !pending)
  const options = useApprovalRuleOptions(pending?.teamId ?? null, pending?.clientId ?? null, open && !!pending)
  const query = pending ? options : saved
  const set = useSetApprovalRule()
  // Null until the add row is opened.
  const [adding, setAdding] = useState<{ categoryId: string; groupId: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  if (query.isLoading) return <PanelSpinner />
  if (!query.data) return <EmptyState title="Could not load the approval rules." hint="Check your connection and try again." />
  const { inherited, groups, categories, canEdit } = query.data
  const rules = pending ? pending.rules : query.data.rules

  // The organisation's groups are marked where a team's are offered beside them.
  const mixed = groups.some((g) => g.teamId !== null)
  const groupLabel = (groupId: string) => {
    const group = groups.find((g) => g.id === groupId)
    if (!group) return 'A group that has gone'
    return mixed && group.teamId === null ? `${group.name} (Organisation)` : group.name
  }
  const how = (groupId: string) => (groups.find((g) => g.id === groupId)?.requiresAll ? 'Everyone in it must approve.' : 'Any one member approves.')
  const categoryName = (categoryId: string) => categories.find((c) => c.id === categoryId)?.name ?? 'A category that has gone'
  const order = (categoryId: string) => categories.findIndex((c) => c.id === categoryId)
  const own = [...rules].sort((a, b) => order(a.categoryId) - order(b.categoryId))
  // The nearest rule for each category this record has none for: the client's before the team's.
  const fallbacks = inherited
    .filter((r, i) => !rules.some((o) => o.categoryId === r.categoryId) && inherited.findIndex((o) => o.categoryId === r.categoryId) === i)
    .sort((a, b) => order(a.categoryId) - order(b.categoryId))
  const free = categories.filter((c) => c.isActive && !rules.some((r) => r.categoryId === c.id))

  // The hook reports a failure itself, so this only tracks the spinner.
  async function run(key: string, categoryId: string, groupId: string | null, done: () => void) {
    if (pending) {
      pending.onChange(withPendingRule(pending.rules, categoryId, groupId))
      return done()
    }
    if (!id) return
    setBusy(key)
    try {
      await set.mutateAsync({ scope, id, categoryId, groupId })
      done()
    } catch {
      // Already shown.
    } finally {
      setBusy(null)
    }
  }

  return (
    // data-documents: the drawers' 38px button rule skips this block, which sizes its own.
    <div data-documents="" className="flex flex-col gap-3 [&_button[role=combobox]]:h-row!">
      {canEdit && groups.length === 0 && (
        <p className="text-helper text-muted-foreground">
          {scope === 'client'
            ? tr("There are no approver groups yet. A client's rules use the organisation's groups, kept in Settings.")
            : "There are no approver groups yet. Add one for the organisation in Settings, or for a team in the team's own drawer."}
        </p>
      )}

      {canEdit &&
        groups.length > 0 &&
        (adding ? (
          <div className={cn(TILE, RAISED, 'flex flex-col gap-3 p-3.5')}>
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label="Document Category"
                placeholder="Select Category"
                value={adding.categoryId}
                options={free.map((c) => ({ value: c.id, label: c.name }))}
                onChange={(categoryId) => setAdding({ ...adding, categoryId })}
                contentClassName="max-h-48"
                searchable
              />
              <SelectField
                label="Approver Group"
                placeholder="Select Group"
                value={adding.groupId}
                options={groups.map((g) => ({ value: g.id, label: groupLabel(g.id) }))}
                onChange={(groupId) => setAdding({ ...adding, groupId })}
                contentClassName="max-h-48"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setAdding(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className={PANEL_BUTTON_PRIMARY}
                disabled={!adding.categoryId || !adding.groupId || busy === 'add'}
                onClick={() => void run('add', adding.categoryId, adding.groupId, () => setAdding(null))}
              >
                {busy === 'add' ? <Spinner /> : <CirclePlus size={14} />}
                Add Rule
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={free.length === 0}
            onClick={() => setAdding({ categoryId: '', groupId: '' })}
            className={cn(TILE, ROW, RAISED, 'h-auto! cursor-pointer py-3.5 text-left transition-colors hover:border-input-hover disabled:cursor-default disabled:opacity-50')}
          >
            <CirclePlus size={16} strokeWidth={1.5} className="shrink-0 text-primary" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-body text-foreground">Add Approval Rule</span>
              <span className="text-helper text-muted-foreground">Send one document category to one approver group.</span>
            </span>
          </button>
        ))}

      {own.map((rule) => (
        <div key={rule.categoryId} className={cn(TILE, ROW, 'py-3 transition-colors hover:border-input-hover hover:bg-row-hover')}>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-body text-foreground">{categoryName(rule.categoryId)}</span>
            <span className="truncate text-helper text-muted-foreground">{`Goes to ${groupLabel(rule.groupId)}. ${how(rule.groupId)}`}</span>
          </span>
          {canEdit &&
            (busy === rule.categoryId ? (
              <Spinner />
            ) : (
              <CardHeaderButton
                icon={Trash2}
                label={`Remove the rule for ${categoryName(rule.categoryId)}`}
                danger
                onClick={() => void run(rule.categoryId, rule.categoryId, null, () => {})}
              />
            ))}
        </div>
      ))}

      {/* What applies where this record says nothing, so the whole picture is on one screen. */}
      {fallbacks.map((rule) => (
        <div key={rule.categoryId} className={cn(TILE, ROW, 'py-3 opacity-60')}>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-body text-foreground">{categoryName(rule.categoryId)}</span>
            <span className="truncate text-helper text-muted-foreground">{tr(`Goes to ${groupLabel(rule.groupId)}. ${FROM[rule.from]}.`)}</span>
          </span>
        </div>
      ))}

      <p className="text-helper text-muted-foreground">{tr(FALLBACK[scope])}</p>
    </div>
  )
}
