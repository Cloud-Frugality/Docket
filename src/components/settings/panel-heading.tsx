import type { ReactNode } from 'react'
import { tr } from '@/lib/terms'

/** How every settings panel starts: its name, a line on what it holds, and its one action on the right. */
export function PanelHeading({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <h3 className="text-label font-normal tracking-wide text-foreground">{tr(title)}</h3>
        <p className="text-helper text-muted-foreground">{tr(hint)}</p>
      </div>
      {action}
    </div>
  )
}
