import { useId, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SheetFooter } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { AppSheet } from '@/components/shared/app-sheet'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  NO_AUTOFILL,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { FilterField } from '@/components/shared/filter-drawer'
import { PageTrail } from '@/components/shared/page-trail'
import { ToggleRow } from '@/components/shared/toggle-row'
import { COUNTRIES } from '@/lib/constants'
import type { LegalEntity, LegalEntityInput } from '@/types/entities'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { tr } from '@/lib/terms'

const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name, flagCode: c.code }))

export type EntityFormValues = Omit<LegalEntityInput, 'entityId'>
type Form = EntityFormValues
type Locale = { defaultCountryCode: string; lockCountry: boolean }

/** The entity form's two pages, in order. */
export const ENTITY_PAGES = [
  { page: 'details', label: 'Entity Details' },
  { page: 'address', label: 'Registered Address' },
] as const
export type EntityPage = (typeof ENTITY_PAGES)[number]['page']

/** The form's starting values: the entity's, or a blank one on the organisation's country. */
export function entityFormOf(entity: LegalEntity | undefined, locale: Locale): Form {
  if (!entity) {
    return {
      registeredName: '',
      tradingName: '',
      registrationNumber: '',
      taxNumber: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      province: '',
      postalCode: '',
      countryCode: locale.defaultCountryCode,
      isActive: true,
      makeDefault: false,
    }
  }
  return {
    registeredName: entity.registeredName,
    tradingName: entity.tradingName,
    registrationNumber: entity.registrationNumber,
    taxNumber: entity.taxNumber,
    addressLine1: entity.addressLine1,
    addressLine2: entity.addressLine2,
    city: entity.city,
    province: entity.province,
    postalCode: entity.postalCode,
    // Locked, it can have no other country.
    countryCode: locale.lockCountry ? locale.defaultCountryCode : entity.countryCode,
    isActive: entity.isActive,
    makeDefault: entity.isDefault,
  }
}

/** What saving sends: the values trimmed, for this entity or a new one. */
export function entityInputOf(form: Form, entity: LegalEntity | undefined): LegalEntityInput {
  return {
    ...form,
    entityId: entity?.id,
    registeredName: form.registeredName.trim(),
    tradingName: form.tradingName.trim(),
    registrationNumber: form.registrationNumber.trim(),
    taxNumber: form.taxNumber.trim(),
    addressLine1: form.addressLine1.trim(),
    addressLine2: form.addressLine2.trim(),
    city: form.city.trim(),
    province: form.province.trim(),
    postalCode: form.postalCode.trim(),
    makeDefault: form.makeDefault && !entity?.isDefault,
  }
}

/**
 * One legal entity: the details a contract or invoice carries.
 * The registered name is what the law knows the company as; the trading
 * name, when it differs, is what it is known as. Saves on its own, for ours
 * and for a client's alike: `onSave` is the caller's mutation.
 */
export function EntityDrawer({
  open,
  onOpenChange,
  entity,
  owner,
  onSave,
  saving,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Absent when adding. */
  entity?: LegalEntity
  /** Whose entity it is, for the subtitle: "NTT", or the client's name. */
  owner: string
  onSave: (input: LegalEntityInput) => Promise<unknown>
  saving: boolean
}) {
  const locale = useOrgLocale()
  const [form, setForm] = useState<Form>(() => entityFormOf(undefined, locale))
  const [attempted, setAttempted] = useState(false)
  const [page, setPage] = useState<EntityPage>('details')
  const formId = useId()

  useResetOnOpen(open, () => {
    setForm(entityFormOf(entity, locale))
    setAttempted(false)
    setPage('details')
  })

  async function save() {
    setAttempted(true)
    // The only required field is on the first page.
    if (!form.registeredName.trim()) return setPage('details')
    try {
      await onSave(entityInputOf(form, entity))
      onOpenChange(false)
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to save the entity.')
    }
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      unsavedValue={form}
      title={entity ? 'Edit Legal Entity' : 'New Legal Entity'}
      subtitle={`A company of ${owner} that documents can name.`}
      width={608}
      footer={
        <SheetFooter className="flex-row items-center justify-end gap-3 border-t border-border px-5 py-4">
          <Button type="button" variant="outline" className={BUTTON_CANCEL} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {page === 'details' ? (
            <Button key="next" type="button" className={BUTTON_SAVE} onClick={() => setPage('address')}>
              Next
            </Button>
          ) : (
            <Button key="save" type="submit" form={formId} className={BUTTON_SAVE} disabled={saving}>
              {saving ? <Spinner /> : entity ? 'Save Changes' : 'Save Entity'}
            </Button>
          )}
        </SheetFooter>
      }
    >
      <PageTrail pages={ENTITY_PAGES} page={page} onPage={setPage} />
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault()
          // Opened from inside a client's form, which must not save too.
          e.stopPropagation()
          if (page === 'details') setPage('address')
          else void save()
        }}
        className="scrollbar-slim grid min-h-0 flex-1 grid-cols-2 content-start gap-4 overflow-y-auto px-5 py-5 [&_button[role=combobox]]:h-row! [&_input]:h-row!"
      >
        <EntityFields form={form} onChange={setForm} entity={entity} attempted={attempted} page={page} />
      </form>
    </AppSheet>
  )
}

/** The entity form's fields, for the drawer and for the Settings pane. Sits in a two-column grid. */
export function EntityFields({
  form,
  onChange,
  entity,
  attempted,
  page,
}: {
  form: EntityFormValues
  onChange: (form: EntityFormValues) => void
  /** Absent when adding. */
  entity?: LegalEntity
  /** A save was tried, so an empty required field shows. */
  attempted: boolean
  page: EntityPage
}) {
  const locale = useOrgLocale()
  const patch = (fields: Partial<EntityFormValues>) => onChange({ ...form, ...fields })
  const nameInvalid = attempted && !form.registeredName.trim()
  return (
    <>
      {page === 'details' ? (
        <>
      <FormSection label="Registered and Trading Names" />
      <FilterField label="Registered Name" required>
        <Input
          value={form.registeredName}
          placeholder="As registered, such as Meridian Bank Limited"
          autoComplete={NO_AUTOFILL}
          maxLength={200}
          aria-invalid={nameInvalid || undefined}
          className={cn(FIELD_INPUT, nameInvalid && FIELD_INVALID_INPUT)}
          onChange={(e) => patch({ registeredName: e.target.value })}
        />
      </FilterField>
      <FilterField label="Trading As">
        <Input
          value={form.tradingName}
          placeholder="Only if it trades under another name"
          autoComplete={NO_AUTOFILL}
          maxLength={200}
          className={FIELD_INPUT}
          onChange={(e) => patch({ tradingName: e.target.value })}
        />
      </FilterField>

      <FormSection label="Registration and Tax Numbers" />
      <FilterField label="Registration Number">
        <Input
          value={form.registrationNumber}
          autoComplete={NO_AUTOFILL}
          maxLength={100}
          className={FIELD_INPUT}
          onChange={(e) => patch({ registrationNumber: e.target.value })}
        />
      </FilterField>
      <FilterField label="VAT or Tax Number">
        <Input
          value={form.taxNumber}
          autoComplete={NO_AUTOFILL}
          maxLength={100}
          className={FIELD_INPUT}
          onChange={(e) => patch({ taxNumber: e.target.value })}
        />
      </FilterField>

      <FormSection label="Default and In Use" />
      <ToggleRow
        className="col-span-2"
        label="Default"
        description={
          entity?.isDefault
            ? 'Documents use this entity unless told otherwise. Make another the default to change it.'
            : 'Documents use this entity unless told otherwise.'
        }
        checked={form.makeDefault}
        disabled={entity?.isDefault || !form.isActive}
        onCheckedChange={(v) => patch({ makeDefault: v })}
      />
      <ToggleRow
        className="col-span-2"
        label="In Use"
        description={tr('Switched off, it is no longer offered. Engagements that name it keep it.')}
        checked={form.isActive}
        disabled={entity?.isDefault}
        onCheckedChange={(v) => patch({ isActive: v, makeDefault: v && form.makeDefault })}
      />
        </>
      ) : (
        <>
      <FormSection label="Registered Address" />
      <FilterField label="Address Line 1" className="col-span-2">
        <Input
          value={form.addressLine1}
          placeholder="Street address"
          autoComplete={NO_AUTOFILL}
          maxLength={200}
          className={FIELD_INPUT}
          onChange={(e) => patch({ addressLine1: e.target.value })}
        />
      </FilterField>
      <FilterField label="Address Line 2" className="col-span-2">
        <Input
          value={form.addressLine2}
          placeholder="Building, floor or suite, if any"
          autoComplete={NO_AUTOFILL}
          maxLength={200}
          className={FIELD_INPUT}
          onChange={(e) => patch({ addressLine2: e.target.value })}
        />
      </FilterField>
      <FilterField label="City">
        <Input
          value={form.city}
          autoComplete={NO_AUTOFILL}
          maxLength={100}
          className={FIELD_INPUT}
          onChange={(e) => patch({ city: e.target.value })}
        />
      </FilterField>
      <FilterField label="Province or State">
        <Input
          value={form.province}
          autoComplete={NO_AUTOFILL}
          maxLength={100}
          className={FIELD_INPUT}
          onChange={(e) => patch({ province: e.target.value })}
        />
      </FilterField>
      <FilterField label="Postal Code">
        <Input
          value={form.postalCode}
          autoComplete={NO_AUTOFILL}
          maxLength={20}
          className={FIELD_INPUT}
          onChange={(e) => patch({ postalCode: e.target.value })}
        />
      </FilterField>
      <SelectField
        label="Country"
        placeholder="Select Country"
        value={form.countryCode}
        disabled={locale.lockCountry}
        options={COUNTRY_OPTIONS}
        onChange={(v) => patch({ countryCode: v })}
        contentClassName="max-h-48"
      />
        </>
      )}
    </>
  )
}
