import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/shared/empty-state'
import { wordDiff } from '@/lib/document-review'
import { formatDateTime } from '@/lib/format'
import type { DocumentSection } from '@/lib/api/generated-documents'
import type { Revision } from '@/lib/api/document-review'

/**
 * Everything non-standard about a document, for its approvers: sections that
 * differ from the template (with the changes), locked sections someone
 * unlocked, optional sections left out, and the AI changes that were taken.
 */
export function ExceptionsPanel({ sections, revisions }: { sections: readonly DocumentSection[]; revisions: readonly Revision[] }) {
  const changed = sections.filter((s) => s.isIncluded && s.text.trim() !== s.originalText.trim())
  const unlocked = sections.filter((s) => s.unlockedByDisplayName)
  const leftOut = sections.filter((s) => !s.isIncluded)
  const taken = revisions.filter((r) => r.status === 'accepted' || r.status === 'edited')
  const titleOf = (sectionId: string) => sections.find((s) => s.id === sectionId)?.title ?? 'A removed section'

  return (
    <div className="flex flex-col gap-4">
      <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">Exceptions</span>
      {changed.length + unlocked.length + leftOut.length + taken.length === 0 ? (
        <EmptyState title="Nothing non-standard." hint="Every section reads as the template wrote it." />
      ) : (
        <>
          {changed.length > 0 && (
            <Group label="Changed From the Template">
              {changed.map((s) => (
                <ChangedSection key={s.id} section={s} />
              ))}
            </Group>
          )}
          {unlocked.length > 0 && (
            <Group label="Unlocked Sections">
              {unlocked.map((s) => (
                <Item key={s.id} title={s.title} note={s.unlockReason ?? ''} meta={`${s.unlockedByDisplayName}, ${formatDateTime(s.unlockedAtUtc)}`} />
              ))}
            </Group>
          )}
          {leftOut.length > 0 && (
            <Group label="Sections Left Out">
              {leftOut.map((s) => (
                <Item key={s.id} title={s.title} />
              ))}
            </Group>
          )}
          {taken.length > 0 && (
            <Group label="AI Changes Taken">
              {taken.map((r) => (
                <Item
                  key={r.id}
                  title={titleOf(r.sectionId)}
                  note={r.instruction}
                  meta={[r.status === 'edited' ? 'Edited, then taken' : 'Taken as proposed', r.resolvedByDisplayName, formatDateTime(r.resolvedAtUtc)]
                    .filter(Boolean)
                    .join(', ')}
                />
              ))}
            </Group>
          )}
        </>
      )}
    </div>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-label text-foreground">{label}</span>
      {children}
    </div>
  )
}

function Item({ title, note, meta }: { title: string; note?: string; meta?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-border bg-card px-3 py-2">
      <span className="truncate text-label text-foreground">{title}</span>
      {note && <p className="text-body whitespace-pre-wrap text-foreground">{note}</p>}
      {meta && <span className="text-helper text-muted-foreground">{meta}</span>}
    </div>
  )
}

// Folded by default: the diff of a long section is a lot to read in a side panel.
function ChangedSection({ section }: { section: DocumentSection }) {
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className="flex flex-col gap-2 rounded-card border border-border bg-card px-3 py-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex cursor-pointer items-center gap-2 text-left text-label text-foreground"
      >
        <Chevron size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{section.title}</span>
      </button>
      {open && (
        <p className="text-body whitespace-pre-wrap text-foreground">
          {wordDiff(section.originalText, section.text).map((part, i) => (
            <span key={i} className={cn(part.removed && 'text-error line-through', part.added && 'text-error underline underline-offset-2')}>
              {part.value}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
