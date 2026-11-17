import { useState } from 'react'
import { Check, CornerUpLeft, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { FIELD_INPUT, FormSection } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { ToggleRow } from '@/components/shared/toggle-row'
import { useFileApproval, useFileApprovalActions } from '@/hooks/use-documents'
import type { FileApproval, RegisterRecord } from '@/lib/api/documents'
import { APPROVAL_STATE_LABELS, MAX_DECISION_COMMENT, type ApprovalState } from '@/lib/document-types'
import { formatDate, formatInstantDate } from '@/lib/format'
import { CHIP, CHIP_TONE, PANEL_BUTTON, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'

const STATE_TONE: Record<ApprovalState, keyof typeof CHIP_TONE> = {
  none: 'neutral',
  pending: 'info',
  approved: 'success',
  sent_back: 'error',
}

// Who did the last thing to the approval, in one line.
function trail(approval: FileApproval): string | null {
  if (approval.state === 'pending' && approval.submittedByDisplayName) {
    return `Sent by ${approval.submittedByDisplayName} on ${formatInstantDate(approval.submittedAtUtc ?? undefined)}.`
  }
  if ((approval.state === 'approved' || approval.state === 'sent_back') && approval.decidedByDisplayName) {
    const who = approval.decidedForDisplayName
      ? `${approval.decidedByDisplayName} for ${approval.decidedForDisplayName}`
      : approval.decidedByDisplayName
    return `${approval.state === 'approved' ? 'Approved' : 'Sent back'} by ${who} on ${formatInstantDate(approval.decidedAtUtc ?? undefined)}.`
  }
  return null
}

/**
 * A stored file's approval, hold and retention, under its details. It reads
 * its own state, so every drawer that shows a file gets the same block.
 */
export function FileApprovalPanel({ record, documentId }: { record: RegisterRecord; documentId: string }) {
  const query = useFileApproval(record, documentId)
  const { submit, decide, hold } = useFileApprovalActions()
  const [comment, setComment] = useState('')
  const [attempted, setAttempted] = useState(false)
  const approval = query.data
  const busy = submit.isPending || decide.isPending || hold.isPending

  if (query.isLoading) {
    return (
      <div className="flex justify-center py-4">
        <Spinner />
      </div>
    )
  }
  if (!approval) return <p className="text-helper text-muted-foreground">Could not load this file's approval.</p>

  const commentMissing = attempted && !comment.trim()
  function send(decision: 'approved' | 'sent_back') {
    // Sending it back needs a reason; approving doesn't.
    if (decision === 'sent_back' && !comment.trim()) return setAttempted(true)
    decide.mutate(
      { record, documentId, decision, comment: comment.trim() },
      {
        onSuccess: () => {
          setComment('')
          setAttempted(false)
        },
      },
    )
  }
  const line = trail(approval)

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormSection label="Approval" />
      <div className="col-span-2 flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className={cn(CHIP, CHIP_TONE[STATE_TONE[approval.state]])}>{APPROVAL_STATE_LABELS[approval.state]}</span>
          {line && <span className="min-w-0 truncate text-helper text-muted-foreground">{line}</span>}
        </div>
        {approval.decisionComment && <p className="text-body whitespace-pre-wrap text-foreground">{approval.decisionComment}</p>}
        {approval.state === 'pending' && !approval.canDecide && approval.decideReason && (
          <p className="text-helper text-muted-foreground">{approval.decideReason}</p>
        )}
      </div>

      {approval.canSubmit && (
        <div className="col-span-2 flex justify-end">
          <Button
            type="button"
            size="sm"
            className={PANEL_BUTTON_PRIMARY}
            disabled={busy}
            onClick={() => submit.mutate({ record, documentId })}
          >
            {submit.isPending ? <Spinner /> : <Send size={14} />}
            Send for Approval
          </Button>
        </div>
      )}

      {approval.canDecide && (
        <>
          {approval.actingForDisplayName && (
            <p className="col-span-2 text-helper text-muted-foreground">{`You are deciding as ${approval.actingForDisplayName}'s delegate.`}</p>
          )}
          <FilterField label="Comment" className="col-span-2">
            <Textarea
              value={comment}
              rows={3}
              maxLength={MAX_DECISION_COMMENT}
              placeholder="Needed when sending it back: what should change?"
              aria-invalid={commentMissing || undefined}
              className={cn(FIELD_INPUT, 'scrollbar-slim min-h-[72px]', commentMissing && 'border-error')}
              onChange={(e) => setComment(e.target.value)}
            />
          </FilterField>
          {commentMissing && <p className="col-span-2 text-helper text-error">Say what needs to change, so the uploader knows.</p>}
          <div className="col-span-2 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} disabled={busy} onClick={() => send('sent_back')}>
              {decide.isPending && decide.variables?.decision === 'sent_back' ? <Spinner /> : <CornerUpLeft size={14} />}
              Send Back
            </Button>
            <Button type="button" size="sm" className={PANEL_BUTTON_PRIMARY} disabled={busy} onClick={() => send('approved')}>
              {decide.isPending && decide.variables?.decision === 'approved' ? <Spinner /> : <Check size={14} />}
              Approve
            </Button>
          </div>
        </>
      )}

      <FormSection label="Hold and Retention" />
      <p className="col-span-2 text-helper text-muted-foreground">
        {approval.retainUntil
          ? approval.retained
            ? `Retained until ${formatDate(approval.retainUntil)}. It can't be removed before then.`
            : `Its retention period ended on ${formatDate(approval.retainUntil)}.`
          : approval.state === 'approved'
            ? 'Its type has no retention period.'
            : 'Retention starts when the file is approved.'}
      </p>
      <ToggleRow
        className="col-span-2"
        label="On Hold"
        description="A file on hold can't be removed or deleted until the hold is lifted."
        checked={approval.onHold}
        disabled={!approval.canHold || busy}
        onCheckedChange={(onHold) => hold.mutate({ record, documentId, onHold })}
      />
    </div>
  )
}
