import { useState } from 'react'
import { Braces } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { FIELD_INPUT, NO_AUTOFILL, POPOVER_PANEL } from '@/components/shared/dialog-form'
import { PANEL_BUTTON } from '@/lib/ui-classes'
import { BUILTIN_PLACEHOLDERS, keyFromLabel, labelFromKey } from '@/lib/template-fields'
import type { FieldView } from '@/lib/template-fields'
import { placeholderOn } from '@/lib/org-modules'
import { useOrgModules } from '@/hooks/use-org-locale'
import { tr } from '@/lib/terms'

/**
 * Pick a field the template already has, or name a new one, and its {key}
 * goes in at the cursor. Naming one creates the field, since the fields panel
 * picks it up from the body.
 */
export function InsertPlaceholder({
  fields,
  onInsert,
  disabled = false,
}: {
  fields: readonly FieldView[]
  onInsert: (key: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const key = keyFromLabel(name)
  const live = fields.filter((f) => !f.is_orphaned)
  const modules = useOrgModules()

  function insert(k: string) {
    onInsert(k)
    setName('')
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className={PANEL_BUTTON} disabled={disabled}>
          <Braces size={14} />
          Insert Placeholder
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className={cn('w-72', POPOVER_PANEL)}>
        <form
          className="flex flex-col gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (key) insert(key)
          }}
        >
          <span className="text-eyebrow tracking-wide text-muted-foreground uppercase">New Field</span>
          <Input
            autoFocus
            value={name}
            placeholder="Example: Start Date"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={60}
            className={cn(FIELD_INPUT, 'h-row!')}
            onChange={(e) => setName(e.target.value)}
          />
          <span className="text-helper text-muted-foreground">{key ? `Inserts {${key}}` : 'Start the name with a letter.'}</span>
          <Button type="submit" size="sm" disabled={!key}>
            Insert
          </Button>
        </form>
        {live.length > 0 && (
          <div className="scrollbar-slim max-h-56 overflow-y-auto border-t border-border p-1">
            <span className="block px-2 pt-2 pb-1 text-eyebrow tracking-wide text-muted-foreground uppercase">Existing Fields</span>
            {live.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => insert(f.key)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-body hover:bg-row-hover"
              >
                <span className="truncate">{f.label}</span>
                <span className="shrink-0 text-helper text-muted-foreground">{`{${f.key}}`}</span>
              </button>
            ))}
          </div>
        )}
        <div className="scrollbar-slim max-h-56 overflow-y-auto border-t border-border p-1">
          <span className="block px-2 pt-2 pb-1 text-eyebrow tracking-wide text-muted-foreground uppercase">Filled Automatically</span>
          {BUILTIN_PLACEHOLDERS.filter((k) => placeholderOn(k, modules)).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => insert(k)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-body hover:bg-row-hover"
            >
              <span className="truncate">{tr(labelFromKey(k))}</span>
              <span className="shrink-0 text-helper text-muted-foreground">{`{${k}}`}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
