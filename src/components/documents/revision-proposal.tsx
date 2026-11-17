import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, TextCursorInput, RefreshCw, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { FIELD_INPUT } from '@/components/shared/dialog-form'
import { MARKDOWN } from '@/components/templates/template-preview'
import { useAcceptRevision, useEditRevision, useProcessRevisionRequests, useRegenerateRevision, useRejectRevision } from '@/hooks/use-document-review'
import { isStale, wordDiff } from '@/lib/document-review'
import { MAX_REVISION_NOTE, MAX_SECTION_TEXT } from '@/lib/constants'
import { PANEL_BUTTON, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import type { Revision } from '@/lib/api/document-review'

type View = 'changes' | 'proposed' | 'original'
const VIEWS: { value: View; label: string }[] = [
  { value: 'changes', label: 'Changes' },
  { value: 'proposed', label: 'Proposed' },
  { value: 'original', label: 'Original' },
]

/**
 * One proposed change to a section: the AI's text against the section's, as a
 * word diff, with Accept, Reject, Edit and Regenerate. A section changed since
 * the instruction was given can only be regenerated or rejected.
 */
export function RevisionProposal({
  revision,
  documentId,
  sectionText,
  editable,
  canEditText,
}: {
  revision: Revision
  documentId: string
  /** The section's text now. */
  sectionText: string
  /** The caller may change this draft. */
  editable: boolean
  /** The section takes typed edits, so the proposal can be edited before accepting. */
  canEditText: boolean
}) {
  const [view, setView] = useState<View>('changes')
  const [mode, setMode] = useState<'read' | 'edit' | 'regenerate'>('read')
  const [text, setText] = useState(revision.proposedText)
  const [note, setNote] = useState('')
  const accept = useAcceptRevision()
  const reject = useRejectRevision()
  const edit = useEditRevision()
  const regenerate = useRegenerateRevision()
  const process = useProcessRevisionRequests()
  const stale = isStale(revision, sectionText)
  const busy = accept.isPending || reject.isPending || edit.isPending || regenerate.isPending || process.isPending

  async function runRegenerate() {
    await regenerate.mutateAsync({ revisionId: revision.id, note: note.trim() })
    setMode('read')
    await process.mutateAsync(documentId)
  }

  return (
    <div className="mt-4 flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
        <span className="text-label text-foreground">Proposed Change</span>
        <span role="group" aria-label="Show" className="ml-auto flex h-8 items-center rounded-badge border border-border p-0.5">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              type="button"
              aria-pressed={view === v.value}
              onClick={() => setView(v.value)}
              className={cn(
                'h-full cursor-pointer rounded-badge px-3 text-button transition-colors',
                view === v.value ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {v.label}
            </button>
          ))}
        </span>
      </div>
      <p className="text-helper whitespace-pre-wrap text-muted-foreground">{revision.instruction}</p>
      {stale && (
        <p className="text-helper text-warning">
          This section changed after the instruction was given. Regenerate to apply it to the current text, or reject it.
        </p>
      )}

      {mode === 'edit' ? (
        <Textarea
          value={text}
          rows={10}
          maxLength={MAX_SECTION_TEXT}
          spellCheck
          className={cn(FIELD_INPUT, 'scrollbar-slim min-h-[180px]')}
          onChange={(e) => setText(e.target.value)}
        />
      ) : view === 'changes' ? (
        <p className="text-body whitespace-pre-wrap text-foreground">
          {wordDiff(revision.originalText, revision.proposedText).map((part, i) => (
            <span
              key={i}
              className={cn(part.removed && 'text-error line-through', part.added && 'text-error underline underline-offset-2')}
            >
              {part.value}
            </span>
          ))}
        </p>
      ) : (
        <div>
          <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>
            {view === 'proposed' ? revision.proposedText : revision.originalText}
          </Markdown>
        </div>
      )}

      {mode === 'regenerate' && (
        <Textarea
          value={note}
          rows={3}
          maxLength={MAX_REVISION_NOTE}
          placeholder="What should be different this time?"
          className={cn(FIELD_INPUT, 'scrollbar-slim')}
          onChange={(e) => setNote(e.target.value)}
        />
      )}

      {editable && (
        <div className="flex flex-wrap justify-end gap-2">
          {mode === 'read' ? (
            <>
              <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={busy} onClick={() => setMode('regenerate')}>
                <RefreshCw size={14} />
                Regenerate
              </Button>
              {canEditText && !stale && (
                <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={busy} onClick={() => setMode('edit')}>
                  <TextCursorInput size={14} />
                  Edit
                </Button>
              )}
              <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={busy} onClick={() => reject.mutate(revision.id)}>
                {reject.isPending ? <Spinner /> : <X size={14} />}
                Reject
              </Button>
              {!stale && (
                <Button size="sm" className={PANEL_BUTTON_PRIMARY} disabled={busy} onClick={() => accept.mutate(revision.id)}>
                  {accept.isPending ? <Spinner /> : <Check size={14} />}
                  Accept
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" className={PANEL_BUTTON} disabled={busy} onClick={() => setMode('read')}>
                Cancel
              </Button>
              {mode === 'edit' ? (
                <Button
                  size="sm"
                  className={PANEL_BUTTON_PRIMARY}
                  disabled={busy || !text.trim()}
                  onClick={() => void edit.mutateAsync({ revisionId: revision.id, text }).then(() => setMode('read'))}
                >
                  {edit.isPending ? <Spinner /> : <Check size={14} />}
                  Accept Edited
                </Button>
              ) : (
                <Button size="sm" className={PANEL_BUTTON_PRIMARY} disabled={busy || !note.trim()} onClick={() => void runRegenerate()}>
                  {busy ? <Spinner /> : <RefreshCw size={14} />}
                  Regenerate
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
