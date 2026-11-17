import type { ReactNode } from 'react'

// A settled empty result has to say so rather than shimmer forever, and "no
// clients yet" is a different fact from "nothing matches this filter".
// col-span-full so it spans the card grids it sits in.
export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="col-span-full flex flex-col items-center gap-2 px-6 py-16 text-center">
      <p className="text-body text-foreground">{title}</p>
      {hint && <p className="text-helper text-muted-foreground">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
