import { Spinner } from '@/components/ui/spinner'

/** A panel's loading state: the spinner in the middle of the Settings pane, whatever sits above it. */
export function PanelSpinner() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <Spinner className="size-6" />
    </div>
  )
}
