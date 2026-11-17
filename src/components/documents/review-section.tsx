import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, LockKeyhole, LockKeyholeOpen, MessageSquarePlus, TextCursorInput, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { FIELD_INPUT } from '@/components/shared/dialog-form'
import { MARKDOWN } from '@/components/templates/template-preview'
import { RevisionProposal } from '@/components/documents/revision-proposal'
import { useDecideUnlock, useEditSection, useRequestUnlock, useSetSectionIncluded } from '@/hooks/use-document-review'
import { canEditByHand, canEditWithAi, isUnlocked } from '@/lib/document-review'
import { MAX_SECTION_TEXT, MAX_UNLOCK_REASON } from '@/lib/constants'
import { formatInstantDate } from '@/lib/format'
import { CHIP, CHIP_TONE, PANEL_BUTTON, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import type { DocumentSection } from '@/lib/api/generated-documents'
import type { Revision, UnlockRequest } from '@/lib/api/document-review'

/**
 * One section of a draft under review. What it offers follows its edit mode:
 * open sections take typed edits and instructions, AI-only sections only
 * instructions, optional sections only the in-or-out switch, and locked ones
 * only a request to unlock.
 */
export function ReviewSection({
  section,
  documentId,
  proposals,
  unlockRequest,
  waiting,
  selected,
  editable,
  canDecide,
  onSelect,
}: {
  section: DocumentSection
  documentId: string
  /** Its open proposed changes. */
  proposals: readonly Revision[]
  /** A pending request to unlock it. */
  unlockRequest: UnlockRequest | undefined
  /** Instructions waiting on this section. */
  waiting: number
  selected: boolean
  editable: boolean
  canDecide: boolean
  /** Makes it the target of the next instruction. */
  onSelect: () => void
}) {
  const [mode, setMode] = useState<'read' | 'edit' | 'unlock'>('read')
  const [text, setText] = useState('')
  const [startedFrom, setStartedFrom] = useState('')
  const [reason, setReason] = useState('')
  const save = useEditSection()
  const include = useSetSectionIncluded()
  const askUnlock = useRequestUnlock()
  const decide = useDecideUnlock()

  const locked = section.editMode === 'locked' && !isUnlocked(section)
  const byHand = canEditByHand(section)
  const withAi = canEditWithAi(section)

  function startEdit() {
    setText(section.text)
    setStartedFrom(section.text)
    setMode('edit')
  }

  return (
    <section
      onClick={withAi && editable ? onSelect : undefined}
      className={cn(
        'rounded-card border bg-card px-6 py-5 transition-colors',
        selected ? 'border-primary' : 'border-border',
        withAi && editable && 'cursor-pointer',
      )}
    >
      <div className={cn('flex flex-wrap items-center gap-2', (locked || !section.isIncluded) && 'opacity-50')}>
        <h2 className="min-w-0 flex-1 text-dialog-heading text-foreground">{section.title}</h2>
        {waiting > 0 && (
          <span className={cn(CHIP, CHIP_TONE.info)}>{waiting === 1 ? '1 Instruction Waiting' : `${waiting} Instructions Waiting`}</span>
        )}
        {section.editMode === 'ai_only' && <span className={cn(CHIP, CHIP_TONE.neutral)}>AI Only</span>}
        {isUnlocked(section) && (
          <span
            className={cn(CHIP, CHIP_TONE.warning)}
            title={`Unlocked by ${section.unlockedByDisplayName}${section.unlockedAtUtc ? ` on ${formatInstantDate(section.unlockedAtUtc)}` : ''}: ${section.unlockReason ?? ''}`}
          >
            <LockKeyholeOpen size={12} />
            Unlocked
          </span>
        )}
        {locked && <LockKeyhole size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" aria-label="Locked" />}
        {section.editMode === 'removable' && (
          <span className="flex items-center gap-2 text-helper text-muted-foreground" onClick={(e) => e.stopPropagation()}>
            {section.isIncluded ? 'Included' : 'Left out'}
            <Switch
              checked={section.isIncluded}
              disabled={!editable || include.isPending}
              aria-label={`Include ${section.title}`}
              onCheckedChange={(v) => include.mutate({ sectionId: section.id, included: v })}
            />
          </span>
        )}
      </div>

      {mode === 'edit' ? (
        <div className="mt-3 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
          <Textarea
            value={text}
            rows={10}
            maxLength={MAX_SECTION_TEXT}
            spellCheck
            className={cn(FIELD_INPUT, 'scrollbar-slim min-h-[180px]')}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-helper text-muted-foreground">Markdown. Keep any {'{placeholder}'} in braces: tables are drawn there.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={save.isPending} onClick={() => setMode('read')}>
              Cancel
            </Button>
            <Button
              size="sm"
              className={PANEL_BUTTON_PRIMARY}
              disabled={save.isPending || text === startedFrom}
              onClick={() =>
                void save.mutateAsync({ sectionId: section.id, text, expectedText: startedFrom }).then(() => setMode('read'))
              }
            >
              {save.isPending ? <Spinner /> : <Check size={14} />}
              Save Section
            </Button>
          </div>
        </div>
      ) : (
        <div className={cn((locked || !section.isIncluded) && 'opacity-50')}>
          {section.displayText.trim() ? (
            <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>
              {section.displayText}
            </Markdown>
          ) : (
            <p className="mt-2 text-body text-muted-foreground">This section is empty.</p>
          )}
        </div>
      )}

      {unlockRequest && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-card border border-warning bg-warning/15 px-4 py-3" onClick={(e) => e.stopPropagation()}>
          <p className="min-w-0 flex-1 text-helper text-foreground">
            {`Unlock requested by ${unlockRequest.requestedByDisplayName} on ${formatInstantDate(unlockRequest.requestedAtUtc)}: `}
            <span className="whitespace-pre-wrap">{unlockRequest.reason}</span>
          </p>
          {canDecide && (
            <span className="flex gap-2">
              <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={decide.isPending} onClick={() => decide.mutate({ requestId: unlockRequest.id, approve: false })}>
                <X size={14} />
                Decline
              </Button>
              <Button size="sm" className={PANEL_BUTTON_PRIMARY} disabled={decide.isPending} onClick={() => decide.mutate({ requestId: unlockRequest.id, approve: true })}>
                <LockKeyholeOpen size={14} />
                Unlock
              </Button>
            </span>
          )}
        </div>
      )}

      {mode === 'unlock' && (
        <div className="mt-4 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
          <Textarea
            value={reason}
            rows={3}
            maxLength={MAX_UNLOCK_REASON}
            placeholder="Why does this section need to change?"
            className={cn(FIELD_INPUT, 'scrollbar-slim')}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={askUnlock.isPending} onClick={() => setMode('read')}>
              Cancel
            </Button>
            <Button
              size="sm"
              className={PANEL_BUTTON_PRIMARY}
              disabled={askUnlock.isPending || !reason.trim()}
              onClick={() =>
                void askUnlock.mutateAsync({ sectionId: section.id, reason: reason.trim() }).then(() => {
                  setReason('')
                  setMode('read')
                })
              }
            >
              {askUnlock.isPending ? <Spinner /> : <LockKeyholeOpen size={14} />}
              Request Unlock
            </Button>
          </div>
        </div>
      )}

      {editable && mode === 'read' && (byHand || withAi || (locked && !unlockRequest)) && (
        <div className="mt-4 flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          {locked && !unlockRequest && (
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={() => setMode('unlock')}>
              <LockKeyholeOpen size={14} />
              Request Unlock
            </Button>
          )}
          {byHand && (
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={startEdit}>
              <TextCursorInput size={14} />
              Edit
            </Button>
          )}
          {withAi && (
            <Button variant="ghost" size="sm" className={PANEL_BUTTON} onClick={onSelect}>
              <MessageSquarePlus size={14} />
              Add Instruction
            </Button>
          )}
        </div>
      )}

      {proposals.map((r) => (
        <div key={r.id} onClick={(e) => e.stopPropagation()}>
          <RevisionProposal
            revision={r}
            documentId={documentId}
            sectionText={section.text}
            editable={editable}
            canEditText={byHand}
          />
        </div>
      ))}
    </section>
  )
}
