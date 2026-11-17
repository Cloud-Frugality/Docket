import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Send, Sparkles, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { PanelBreadcrumb } from '@/components/shared/panel-breadcrumb'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { StatusDot } from '@/components/shared/status-dot'
import { InstructionsPanel } from '@/components/documents/instructions-panel'
import { ApprovalPanel } from '@/components/documents/approval-panel'
import { ExceptionsPanel } from '@/components/documents/exceptions-panel'
import { ReviewSection } from '@/components/documents/review-section'
import { useDeleteDraft, useGeneratedDocument } from '@/hooks/use-generated-documents'
import { useDocumentReview, useProcessRevisionRequests, useSubmitDocument } from '@/hooks/use-document-review'
import { usePermissions } from '@/hooks/use-permissions'
import { APPROVAL_DECISION_LABELS, APPROVAL_STEP_LABELS, GENERATED_DOCUMENT_STATUS_LABELS } from '@/lib/constants'
import { GENERATED_STATUS_TONE } from '@/components/documents/generated-document-card'
import { submitBlockers } from '@/lib/document-review'
import { formatInstantDate } from '@/lib/format'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY, PANEL_PADDING } from '@/lib/ui-classes'

/**
 * One generated document under review. The sections run down the page; the
 * instructions for the AI sit on the right. Proposed changes appear under
 * their section to accept, edit or reject, and the draft goes for approval
 * once none are left open.
 */
export default function GeneratedDocumentRoute() {
  const { documentId } = useParams()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const query = useGeneratedDocument(documentId)
  const reviewQuery = useDocumentReview(documentId)
  const deleteDraft = useDeleteDraft()
  const process = useProcessRevisionRequests()
  const submit = useSubmitDocument()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  // The section the next instruction is for; null is the whole document.
  const [target, setTarget] = useState<string | null>(null)

  if (query.isLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    )
  }
  if (!query.data) {
    return (
      <EmptyState
        title={query.isError ? 'Could not load the document.' : 'Document not found.'}
        hint="It may have been deleted, or belong to a team you are not in."
        action={
          <Button variant="outline" className="text-body font-normal" onClick={() => navigate('/documents')}>
            All Documents
          </Button>
        }
      />
    )
  }

  const { document: doc, sections } = query.data
  const review = reviewQuery.data
  const facts = [doc.referenceNumber, doc.clientName, doc.engagementName, doc.teamName, `${doc.templateName}`].filter(Boolean)
  const editable = !!review?.canEdit && can('Documents', 'write')
  const canDecide = !!review?.canDecideUnlock && can('Documents', 'write')
  const waiting = review?.requests.filter((r) => r.status === 'pending') ?? []
  const blockers = review ? submitBlockers(review) : []
  // Back in draft after an approver sent it back: what they said.
  const lastDecision = review?.approvals.filter((a) => a.decision !== 'pending').at(-1)
  const sentBack = doc.status === 'draft' && lastDecision && lastDecision.decision !== 'approved' ? lastDecision : null

  return (
    <div className="-m-6 flex h-svh flex-col">
      <header className={cn('flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border', PANEL_PADDING, 'pb-6')}>
        <PanelBreadcrumb crumbs={[{ label: 'All Documents', onClick: () => navigate('/documents') }, { label: doc.title }]} variant="back" />
        <span className="flex items-center gap-3 text-helper text-muted-foreground">
          <StatusDot tone={GENERATED_STATUS_TONE[doc.status]} label={GENERATED_DOCUMENT_STATUS_LABELS[doc.status]} />
          <span>{facts.join(', ')}</span>
          <span>{`Created ${formatInstantDate(doc.createdAtUtc)} by ${doc.createdByDisplayName}`}</span>
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {doc.canDelete && can('Documents', 'delete') && (
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={14} />
              Delete Draft
            </Button>
          )}
          {editable && (
            <>
              <Button
                variant="ghost"
                size="sm"
                className={PANEL_BUTTON}
                disabled={waiting.length === 0 || process.isPending || !review?.aiConfigured}
                title={review?.aiConfigured ? undefined : 'Text assistance is not set up yet. An administrator needs to add the API key.'}
                onClick={() => process.mutate(doc.id)}
              >
                {process.isPending ? <Spinner /> : <Sparkles size={14} />}
                {waiting.length > 0 ? `Process Instructions (${waiting.length})` : 'Process Instructions'}
              </Button>
              <Button
                size="sm"
                className={PANEL_BUTTON_PRIMARY}
                disabled={blockers.length > 0 || submit.isPending}
                title={blockers.join(' ') || undefined}
                onClick={() => setConfirmSubmit(true)}
              >
                <Send size={14} />
                Submit for Approval
              </Button>
            </>
          )}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className={cn('scrollbar-slim min-w-0 flex-1 overflow-y-auto', PANEL_PADDING)}>
          <div className="mx-auto flex max-w-[860px] flex-col gap-4">
            {editable && blockers.length > 0 && <p className="text-helper text-muted-foreground">{blockers.join(' ')}</p>}
            {doc.status !== 'draft' && (
              <p className="text-helper text-muted-foreground">
                {doc.status === 'in_review'
                  ? 'Submitted for approval. The content can no longer change.'
                  : doc.status === 'approved'
                    ? 'Approved. This document can no longer change.'
                    : 'This document can no longer change.'}
              </p>
            )}
            {sentBack && (
              <div className="flex flex-col gap-1 rounded-card border border-warning bg-warning/15 px-4 py-3">
                <span className="text-label text-foreground">
                  {`${APPROVAL_STEP_LABELS[sentBack.step]}: ${APPROVAL_DECISION_LABELS[sentBack.decision]} by ${sentBack.decidedByDisplayName}`}
                </span>
                <p className="text-body whitespace-pre-wrap text-foreground">{sentBack.comment}</p>
              </div>
            )}
            {sections.map((s) => (
              <ReviewSection
                key={s.id}
                section={s}
                documentId={doc.id}
                proposals={review?.revisions.filter((r) => r.sectionId === s.id && r.status === 'proposed') ?? []}
                unlockRequest={review?.unlockRequests.find((u) => u.sectionId === s.id && u.status === 'pending')}
                waiting={waiting.filter((r) => r.sectionId === s.id).length}
                selected={target === s.id}
                editable={editable}
                canDecide={canDecide}
                onSelect={() => setTarget(s.id)}
              />
            ))}
          </div>
        </div>
        <aside className="scrollbar-slim w-[380px] shrink-0 overflow-y-auto border-l border-border px-5 py-6">
          {review && doc.status !== 'draft' ? (
            <div className="flex flex-col gap-8">
              <ApprovalPanel open={review.approval} approvals={review.approvals} currency={doc.currency} canWrite={can('Documents', 'write')} />
              <ExceptionsPanel sections={sections} revisions={review.revisions} />
            </div>
          ) : review ? (
            <InstructionsPanel
              documentId={doc.id}
              sections={sections}
              requests={review.requests}
              target={target}
              onTargetChange={setTarget}
              editable={editable}
            />
          ) : reviewQuery.isError ? (
            <EmptyState title="Could not load the instructions." hint="Check your connection and try again." />
          ) : (
            <div className="flex justify-center py-16">
              <Spinner />
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmSubmit}
        onOpenChange={setConfirmSubmit}
        title="Submit for Approval"
        message={`${doc.referenceNumber} goes to its approvers and its content freezes. It can only change again if they send it back.`}
        confirmLabel="Submit for Approval"
        pending={submit.isPending}
        onConfirm={() =>
          submit.mutate(doc.id, {
            onSuccess: () => setConfirmSubmit(false),
          })
        }
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete Draft"
        message={`${doc.referenceNumber} and everything in it will be deleted. This cannot be undone.`}
        confirmLabel="Delete Draft"
        pending={deleteDraft.isPending}
        onConfirm={() =>
          void deleteDraft.mutateAsync(doc.id).then(() => navigate('/documents'))
        }
      />
    </div>
  )
}
