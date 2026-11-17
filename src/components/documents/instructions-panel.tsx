import { useState } from 'react'
import { CirclePlus, RotateCcw, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState } from '@/components/shared/empty-state'
import { CardHeaderButton } from '@/components/shared/entity-card'
import { FIELD_INPUT, SelectField } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { useAddRevisionRequest, useDeleteRevisionRequest, useRetryRevisionRequest } from '@/hooks/use-document-review'
import { canEditWithAi } from '@/lib/document-review'
import { MAX_INSTRUCTION, REVISION_REQUEST_STATUS_LABELS, type RevisionRequestStatus } from '@/lib/constants'
import { formatDateTime } from '@/lib/format'
import { CHIP, CHIP_TONE, PANEL_BUTTON_PRIMARY } from '@/lib/ui-classes'
import type { DocumentSection } from '@/lib/api/generated-documents'
import type { RevisionRequest } from '@/lib/api/document-review'

const WHOLE = 'whole'

const STATUS_TONE: Record<RevisionRequestStatus, keyof typeof CHIP_TONE> = {
  pending: 'info',
  processing: 'warning',
  processed: 'success',
  failed: 'error',
}

/**
 * The right-hand panel: instructions for the AI, aimed at one section or the
 * whole document, and what became of each. They wait until Process
 * Instructions sends them all together.
 */
export function InstructionsPanel({
  documentId,
  sections,
  requests,
  target,
  onTargetChange,
  editable,
}: {
  documentId: string
  sections: readonly DocumentSection[]
  requests: readonly RevisionRequest[]
  /** A section id, or null for the whole document. */
  target: string | null
  onTargetChange: (sectionId: string | null) => void
  editable: boolean
}) {
  const [instruction, setInstruction] = useState('')
  const add = useAddRevisionRequest()
  const remove = useDeleteRevisionRequest()
  const retry = useRetryRevisionRequest()
  const targets = sections.filter(canEditWithAi)
  const titleOf = (sectionId: string | null) =>
    sectionId === null ? 'Whole Document' : (sections.find((s) => s.id === sectionId)?.title ?? 'A removed section')
  const newestFirst = [...requests].reverse()

  return (
    <div className="flex flex-col gap-4">
      <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">Instructions</span>

      {editable && (
        <div className="flex flex-col gap-3 [&_button[role=combobox]]:h-row!">
          <SelectField
            label="Apply To"
            value={target ?? WHOLE}
            options={[{ value: WHOLE, label: 'Whole Document' }, ...targets.map((s) => ({ value: s.id, label: s.title }))]}
            onChange={(v) => onTargetChange(v === WHOLE ? null : v)}
          />
          <FilterField label="Instruction">
            <Textarea
              value={instruction}
              rows={4}
              maxLength={MAX_INSTRUCTION}
              placeholder={target === null ? 'Such as: make the tone more formal throughout.' : 'Such as: shorten this to three sentences.'}
              className={cn(FIELD_INPUT, 'scrollbar-slim')}
              onChange={(e) => setInstruction(e.target.value)}
            />
          </FilterField>
          <div className="flex justify-end">
            <Button
              size="sm"
              className={PANEL_BUTTON_PRIMARY}
              disabled={add.isPending || !instruction.trim()}
              onClick={() =>
                void add.mutateAsync({ documentId, sectionId: target, instruction: instruction.trim() }).then(() => setInstruction(''))
              }
            >
              {add.isPending ? <Spinner /> : <CirclePlus size={14} />}
              Add Instruction
            </Button>
          </div>
        </div>
      )}

      {newestFirst.length === 0 ? (
        <EmptyState
          title="No instructions yet."
          hint={editable ? 'Pick a section, or the whole document, and say what should change.' : undefined}
        />
      ) : (
        newestFirst.map((r) => (
          <div key={r.id} className="flex flex-col gap-1.5 rounded-card border border-border bg-card px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-label text-foreground">{titleOf(r.sectionId)}</span>
              <span className={cn(CHIP, CHIP_TONE[STATUS_TONE[r.status]])}>{REVISION_REQUEST_STATUS_LABELS[r.status]}</span>
              {editable && r.status === 'failed' && (
                <CardHeaderButton icon={RotateCcw} label="Try again" onClick={() => retry.mutate(r.id)} disabled={retry.isPending} />
              )}
              {editable && (r.status === 'pending' || r.status === 'failed') && (
                <CardHeaderButton icon={Trash2} label="Remove instruction" onClick={() => remove.mutate(r.id)} danger disabled={remove.isPending} />
              )}
            </div>
            <p className="text-body whitespace-pre-wrap text-foreground">{r.instruction}</p>
            {r.error && <p className={cn('text-helper', r.status === 'failed' ? 'text-error' : 'text-muted-foreground')}>{r.error}</p>}
            <span className="text-helper text-muted-foreground">{`${r.createdByDisplayName}, ${formatDateTime(r.createdAtUtc)}`}</span>
          </div>
        ))
      )}
    </div>
  )
}
