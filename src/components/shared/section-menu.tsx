import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tr } from '@/lib/terms'

/**
 * The menu down the left of a drawer with several sections (Settings, a
 * user): each section named, the one on show marked.
 */
export function SectionMenu<K extends string>({
  label,
  sections,
  section,
  onSection,
}: {
  /** What the menu is, for a screen reader. */
  label: string
  sections: readonly { key: K; label: string; icon: LucideIcon }[]
  section: K
  onSection: (key: K) => void
}) {
  return (
    <nav aria-label={tr(label)} className="flex w-[184px] shrink-0 flex-col gap-1 border-r border-border p-3">
      {sections.map(({ key, label: name, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-current={section === key ? 'page' : undefined}
          onClick={() => onSection(key)}
          className={cn(
            'flex h-8 cursor-pointer items-center gap-2.5 rounded-badge px-3 text-left text-label transition-colors',
            section === key ? 'bg-surface-raised text-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon size={14} strokeWidth={1.5} className="shrink-0" />
          <span className="truncate">{tr(name)}</span>
        </button>
      ))}
    </nav>
  )
}
