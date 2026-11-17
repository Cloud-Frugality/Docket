import { useId, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import { BUTTON_CANCEL, BUTTON_SAVE, FIELD_INPUT, FIELD_INVALID_INPUT, NO_AUTOFILL, SelectField, useResetOnOpen } from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { useCreateTeam } from '@/hooks/use-teams'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { COUNTRIES } from '@/lib/constants'

const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))

// Create a team with its name and country. Members are added afterwards in
// the team's drawer, which opens once it is created.
export function TeamDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The new team's id, so the page can open its drawer. */
  onCreated: (id: string) => void
}) {
  const createTeam = useCreateTeam()
  const [name, setName] = useState('')
  const locale = useOrgLocale()
  const [countryCode, setCountryCode] = useState('')
  const [attempted, setAttempted] = useState(false)
  const formId = useId()

  useResetOnOpen(open, () => {
    setName('')
    // Starts on the organisation's country; locked, it can have no other.
    setCountryCode(locale.defaultCountryCode)
    setAttempted(false)
  })

  const nameInvalid = attempted && !name.trim()
  const countryInvalid = attempted && !countryCode

  async function onSave() {
    setAttempted(true)
    if (!name.trim() || !countryCode) return
    try {
      const { id } = await createTeam.mutateAsync({ name: name.trim(), countryCode })
      onCreated(id)
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to create the team.')
    }
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      unsavedValue={{ name, countryCode }}
      title="New Team"
      subtitle="Name the team and say where it is. You add its members next."
      width={608}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} className={BUTTON_SAVE} disabled={createTeam.isPending}>
            {createTeam.isPending ? <Spinner /> : 'Create Team'}
          </Button>
        </SheetFooter>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          void onSave()
        }}
        className="scrollbar-slim grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row!"
      >
        <FilterField label="Team Name" required className="col-span-2">
          <Input
            value={name}
            placeholder="Example: CX & Design"
            autoComplete={NO_AUTOFILL}
            spellCheck={false}
            maxLength={200}
            aria-invalid={nameInvalid || undefined}
            className={cn(FIELD_INPUT, 'h-row!', nameInvalid && FIELD_INVALID_INPUT)}
            onChange={(e) => setName(e.target.value)}
          />
        </FilterField>
        <SelectField
          label="Country"
          required
          placeholder="Select Country"
          value={countryCode}
          invalid={countryInvalid}
          disabled={locale.lockCountry}
          options={COUNTRY_OPTIONS}
          onChange={setCountryCode}
          contentClassName="max-h-48"
        />
      </form>
    </AppSheet>
  )
}
