import { useState } from 'react'
import { Check, CornerUpLeft, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { FIELD_INPUT } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { useDecideApproval } from '@/hooks/use-document-review'
import {
  APPROVAL_DECISION_LABELS,
  APPROVAL_STEP_LABELS,
  APPROVAL_STEPS,
  MAX_APPROVAL_COMMENT,
  type ApprovalDecision,
} from '@/lib/constants'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { CHIP, CHIP_TONE, PANEL_BUTTON, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import type { Approval, OpenApproval } from '@/lib/api/document-review'

const DECISION_TONE: Record<Approval['decision'], keyof typeof CHIP_TONE> = {
  pending: 'info',
  approved: 'success',
  rejected: 'error',
  changes_requested: 'warning',
}

/**
 * Where a submitted document stands: content approval, then value sign-off,
 * the decision for whoever may make it, and every decision so far.
 */
export function ApprovalPanel({
  open,
  approvals,
  currency,
  canWrite,
}: {
  open: OpenApproval | null
  approvals: readonly Approval[]
  currency: string
  canWrite: boolean
}) {
  const decide = useDecideApproval()
  const [comment, setComment] = useState('')
  const [attempted, setAttempted] = useState(false)
  const [pending, setPending] = useState<ApprovalDecision | null>(null)
  const newestFirst = [...approvals].filter((a) => a.decision !== 'pending').reverse()
  const commentMissing = attempted && !comment.trim()
  // Each submission starts with a content step, so the latest one begins this round.
  const roundStart = approvals.map((a) => a.step).lastIndexOf('content')
  const round = roundStart < 0 ? [] : approvals.slice(roundStart)

  function send(decision: ApprovalDecision) {
    if (!open) return
    // A send-back needs a reason the author can act on.
    if (decision !== 'approved' && !comment.trim()) {
      setAttempted(true)
      return
    }
    setPending(decision)
    decide.mutate(
      { approvalId: open.id, decision, comment: comment.trim() },
      {
        onSuccess: () => {
          setComment('')
          setAttempted(false)
        },
        onSettled: () => setPending(null),
      },
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">Approval</span>

      {/* The two steps, the open one marked. */}
      <div className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
        {APPROVAL_STEPS.map((step, i) => {
          const shown = round.find((a) => a.step === step)?.decision
          return (
            <div key={step} className="flex items-center gap-3 px-3 py-2">
              <span className="text-label text-muted-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-label text-foreground">{APPROVAL_STEP_LABELS[step]}</span>
              {shown && <span className={cn(CHIP, CHIP_TONE[DECISION_TONE[shown]])}>{APPROVAL_DECISION_LABELS[shown]}</span>}
            </div>
          )
        })}
      </div>

      {open && (
        <div className="flex flex-col gap-3">
          <p className="text-helper text-muted-foreground">
            {open.step === 'value'
              ? `Document total: ${formatCurrency(open.value, currency)}.`
              : 'Check the content and the exceptions below.'}
          </p>
          {open.canDecide && canWrite ? (
            <>
              {open.actingForDisplayName && (
                <p className="text-helper text-muted-foreground">{`You are deciding as ${open.actingForDisplayName}'s delegate.`}</p>
              )}
              <FilterField label="Comment">
                <Textarea
                  value={comment}
                  rows={3}
                  maxLength={MAX_APPROVAL_COMMENT}
                  placeholder="Needed when sending it back: what should change?"
                  aria-invalid={commentMissing || undefined}
                  className={cn(FIELD_INPUT, 'scrollbar-slim', commentMissing && 'border-error')}
                  onChange={(e) => setComment(e.target.value)}
                />
              </FilterField>
              {commentMissing && <p className="text-helper text-error">Say what needs to change, so the author knows.</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={decide.isPending} onClick={() => send('rejected')}>
                  {pending === 'rejected' ? <Spinner /> : <X size={14} />}
                  Reject
                </Button>
                <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={decide.isPending} onClick={() => send('changes_requested')}>
                  {pending === 'changes_requested' ? <Spinner /> : <CornerUpLeft size={14} />}
                  Request Changes
                </Button>
                <Button size="sm" className={PANEL_BUTTON_PRIMARY} disabled={decide.isPending} onClick={() => send('approved')}>
                  {pending === 'approved' ? <Spinner /> : <Check size={14} />}
                  Approve
                </Button>
              </div>
            </>
          ) : (
            open.reason && <p className="text-helper text-muted-foreground">{open.reason}</p>
          )}
        </div>
      )}

      {newestFirst.map((a) => (
        <div key={a.id} className="flex flex-col gap-1.5 rounded-card border border-border bg-card px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-label text-foreground">{APPROVAL_STEP_LABELS[a.step]}</span>
            <span className={cn(CHIP, CHIP_TONE[DECISION_TONE[a.decision]])}>{APPROVAL_DECISION_LABELS[a.decision]}</span>
          </div>
          {a.comment && <p className="text-body whitespace-pre-wrap text-foreground">{a.comment}</p>}
          <span className="text-helper text-muted-foreground">
            {[a.actingForDisplayName ? `${a.decidedByDisplayName} for ${a.actingForDisplayName}` : a.decidedByDisplayName, formatDateTime(a.decidedAtUtc)]
              .filter(Boolean)
              .join(', ')}
          </span>
        </div>
      ))}
    </div>
  )
}
