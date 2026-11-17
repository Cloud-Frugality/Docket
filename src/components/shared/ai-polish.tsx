import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { FIELD_INPUT, POPOVER_PANEL } from '@/components/shared/dialog-form'
import { useAiSettings, usePolishText } from '@/hooks/use-ai'
import type { PolishKind } from '@/lib/api/ai'

/**
 * Offers to fix the spelling and grammar of what somebody typed without
 * changing what they said. The rules for that live in the edge function's
 * prompt, where they can be tested. The result is always shown before it's
 * kept, since the words are the author's. The button is hidden when there's
 * no API key, so nobody presses one that can't work.
 */
export function AiPolishButton({
  value,
  onAccept,
  kind = 'text',
  disabled,
  className,
}: {
  value: string
  /** Names follow different rules: casing and spelling may change, what they refer to may not. */
  kind?: PolishKind
  onAccept: (next: string) => void
  disabled?: boolean
  className?: string
}) {
  const settings = useAiSettings()
  const polish = usePolishText()
  // "Nothing changed" is shown as a result, not an error, because otherwise
  // it looks like the button is broken.
  const [result, setResult] = useState<{ text: string; unchanged: boolean } | null>(null)
  const [edited, setEdited] = useState('')
  // Open is its own state so the result outlives the close. Clearing it on
  // close flashed the other panel during the exit animation.
  const [open, setOpen] = useState(false)

  if (settings.data?.configured !== true) return null

  const empty = value.trim().length === 0
  function close() {
    setOpen(false)
  }

  return (
    // A popover rather than a drawer, since the suggestion belongs to the box it came from.
    <Popover open={open} onOpenChange={(next) => !next && close()}>
      <PopoverTrigger asChild>
        <button
          type="button"
          // A plain title rather than a tooltip, to avoid a floating layer
          // over the drawers and popovers this often sits in.
          title={empty ? 'Type something first' : 'Tidy up the spelling and grammar'}
          aria-label="Tidy up this text"
          disabled={disabled || empty || polish.isPending}
          onClick={(e) => {
            // The field is often inside a card or row with its own click handler.
            e.stopPropagation()
            polish.mutate({ text: value, kind }, {
              onSuccess: (reply) => {
                setEdited(reply.text)
                setResult({ text: reply.text, unchanged: reply.text.trim() === value.trim() })
                setOpen(true)
              },
            })
          }}
          // No hover fill: any shape read as a box inside the field. The icon
          // brightening is enough.
          className={cn(
            'flex size-6 shrink-0 items-center justify-center text-muted-foreground transition-colors',
            'not-disabled:cursor-pointer not-disabled:hover:text-foreground',
            'disabled:opacity-50',
            className,
          )}
        >
          {polish.isPending ? <Spinner className="size-3.5" /> : <Sparkles size={14} strokeWidth={1.5} />}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className={cn(POPOVER_PANEL, 'w-[380px]')}>
        {result?.unchanged ? (
          // The prompt won't invent meaning, so text it can't read comes back
          // as it was. The panel explains both reasons rather than guessing.
          <div className="flex flex-col gap-3 p-4">
            <div>
              <p className="text-label text-foreground">Nothing Changed</p>
              <p className="text-helper text-muted-foreground pt-1 pb-1">
                Either this already reads as you meant it, or there is not enough here to work with.
                The assistant never guesses at meaning, so it leaves anything it cannot read exactly
                as it found it. Worth a look in case something was typed in by accident.
              </p>
            </div>
            <Textarea
              readOnly
              value={value}
              className="min-h-[72px] resize-none rounded-input border border-border bg-input-bg text-body focus-visible:border-border focus-visible:ring-0 md:text-body"
            />
            <Button type="button" variant="outline" className="h-8 text-button font-normal" onClick={close}>
              Done
            </Button>
          </div>
        ) : (
        <div className="flex flex-col gap-3 p-4">
          <div>
            <p className="text-label text-foreground">Tidied Up</p>
            <p className="text-helper text-muted-foreground">
              Nothing changes until you pick one. Keep whichever reads better.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="text-helper text-muted-foreground">Yours</p>
            {/* No focus border or resize grip, so it reads as read-only. */}
            <Textarea
              readOnly
              value={value}
              className="min-h-[72px] resize-none rounded-input border border-border bg-input-bg text-body focus-visible:border-border focus-visible:ring-0 md:text-body"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="text-helper text-foreground">Suggested</p>
            {/* Editable, so a nearly right suggestion can be fixed in place. */}
            <Textarea
              autoFocus
              value={edited}
              onChange={(e) => setEdited(e.target.value)}
              className={cn(FIELD_INPUT, 'min-h-[72px] resize-none')}
            />
          </div>

          {/* Keep Mine is outlined because the default should be what they wrote. */}
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              className="h-8 flex-1 text-button font-normal"
              onClick={close}
            >
              Keep Mine
            </Button>
            <Button
              type="button"
              className="h-8 flex-1 text-button font-normal"
              disabled={edited.trim().length === 0}
              onClick={() => {
                onAccept(edited)
                close()
              }}
            >
              Use This
            </Button>
          </div>
        </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
