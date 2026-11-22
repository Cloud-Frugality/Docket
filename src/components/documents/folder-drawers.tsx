import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { FilterField } from '@/components/shared/filter-drawer'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  NO_AUTOFILL,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { cn } from '@/lib/utils'

// Matches the server's limit.
const MAX_FOLDER_NAME = 120

/** Cancel and the drawer's one verb, which submits its form. */
export function Footer({ formId, saving, label, onCancel }: { formId: string; saving: boolean; label: string; onCancel: () => void }) {
  return (
    <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
      <Button type="button" variant="outline" className={cn(BUTTON_CANCEL, 'min-w-0 flex-1')} onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" form={formId} className={cn(BUTTON_SAVE, 'min-w-0 flex-1')} disabled={saving}>
        {saving ? <Spinner /> : label}
      </Button>
    </SheetFooter>
  )
}

/** Names a new folder, or renames one. */
export function FolderNameDrawer({
  open,
  onOpenChange,
  current,
  where,
  saving,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The name it has now; absent for a new folder. */
  current?: string
  /** Where a new folder goes, as the breadcrumb reads. */
  where: string
  saving: boolean
  onSave: (name: string) => Promise<void>
}) {
  const formId = useId()
  const [name, setName] = useState('')
  const [attempted, setAttempted] = useState(false)
  useResetOnOpen(open, () => {
    setName(current ?? '')
    setAttempted(false)
  })
  const invalid = attempted && !name.trim()

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={current === undefined ? 'New Folder' : 'Rename Folder'}
      subtitle={current === undefined ? `In ${where}.` : `Was ${current}.`}
      width={420}
      unsavedValue={name}
      footer={<Footer formId={formId} saving={saving} label={current === undefined ? 'Create Folder' : 'Save Changes'} onCancel={() => onOpenChange(false)} />}
    >
      <form
        id={formId}
        className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-5 [&_input]:h-row!"
        onSubmit={(e) => {
          e.preventDefault()
          setAttempted(true)
          if (name.trim()) void onSave(name.trim())
        }}
      >
        <FilterField label="Folder Name" required htmlFor={`${formId}-name`}>
          <Input
            id={`${formId}-name`}
            autoFocus
            value={name}
            placeholder="Folder Name"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={MAX_FOLDER_NAME}
            aria-invalid={invalid || undefined}
            className={cn(FIELD_INPUT, invalid && FIELD_INVALID_INPUT)}
            onChange={(e) => setName(e.target.value)}
          />
        </FilterField>
      </form>
    </AppSheet>
  )
}
