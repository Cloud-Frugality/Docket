import { useEffect, useState } from 'react'
import type { PendingDocument } from '@/components/shared/documents-field'
import { notifyError } from '@/lib/notify'
import { cn } from '@/lib/utils'
import { Textarea } from '@/components/ui/textarea'
import {
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { AiPolishButton } from '@/components/shared/ai-polish'
import { FilterField } from '@/components/shared/filter-drawer'
import { PanelHeading } from '@/components/settings/panel-heading'
import { BUG_LOCATIONS, FEATURE_IMPACTS, FEATURE_TYPES } from '@/lib/constants'
import { useCreateFeatureRequest, useUploadFeatureRequestDocument } from '@/hooks/use-feature-requests'
import { FeatureRequestDocuments } from '@/components/features/feature-request-documents'

// Anyone can log a request, and the server records who. On submit the server
// rewrites the description with AI, so the requester can write freely. Their
// own words are kept alongside it.
export function RequestFeaturePanel({
  open,
  formId,
  onDone,
  onStateChange,
}: {
  open: boolean
  /** The drawer's footer button submits this form. */
  formId: string
  onDone: () => void
  /** What has been typed, and whether it is being sent. */
  onStateChange: (value: string, pending: boolean) => void
}) {
  const create = useCreateFeatureRequest()
  const uploadDocument = useUploadFeatureRequestDocument()

  const [area, setArea] = useState('')
  const [featureType, setFeatureType] = useState('')
  const [impact, setImpact] = useState('')
  const [description, setDescription] = useState('')
  // Files picked before submitting. They upload once the create returns an id.
  const [pendingDocuments, setPendingDocuments] = useState<PendingDocument[]>([])
  // Set on the first blocked save, so empty required fields flag inline.
  const [attempted, setAttempted] = useState(false)

  useResetOnOpen(open, () => {
    setArea('')
    setFeatureType('')
    setImpact('')
    setDescription('')
    setPendingDocuments([])
    setAttempted(false)
  })

  const areaInvalid = attempted && !area
  const featureTypeInvalid = attempted && !featureType
  const descriptionInvalid = attempted && !description.trim()

  const value = JSON.stringify([area, featureType, impact, description, pendingDocuments.map((p) => p.file.name)])
  const pending = create.isPending || uploadDocument.isPending
  useEffect(() => onStateChange(value, pending), [onStateChange, value, pending])

  async function onSave() {
    setAttempted(true)
    if (!area || !featureType || !description.trim()) {
      // Shown inline, so no toast.
      return
    }
    try {
      const result = await create.mutateAsync({
        area,
        featureType,
        impact: impact || undefined,
        description: description.trim(),
      })
      // A failed upload doesn't undo the request. It is logged either way.
      const id = result.id
      if (id) await Promise.allSettled(pendingDocuments.map(({ file, metadata }) => uploadDocument.mutateAsync({ featureRequestId: id, file, metadata })))
      // The request is still logged with the raw text, but the reason a
      // rewrite was skipped is worth seeing.
      if (result.rewordError) {
        notifyError(`Logged as ${result.reference}, but AI rewrite was skipped: ${result.rewordError}`)
      }
      onDone()
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to log the feature request.')
    }
  }

  return (
    <>
      <PanelHeading
        title="Request a Feature"
        hint="Tell us what you need and the difference it would make, so it can be sized and scheduled."
      />

        {/* A real form so Enter submits. The footer button joins through the
            form attribute. */}
        <form
          id={formId}
          onSubmit={(e) => {
            e.preventDefault()
            void onSave()
          }}
          // The 38px button rule stops at the attachments block, whose drop
          // zone and row icons keep their own sizes.
          className="grid grid-cols-2 content-start gap-4 [&_button:not([data-documents]_button)]:h-row! [&_input]:h-row!"
        >
          <SelectField label="Area" required placeholder="Select Area" value={area} invalid={areaInvalid} options={BUG_LOCATIONS} onChange={setArea} />
          <SelectField label="Feature Type" required placeholder="Select Type" value={featureType} invalid={featureTypeInvalid} options={FEATURE_TYPES} onChange={setFeatureType} />
          <SelectField label="Impact" placeholder="Select Impact" value={impact} options={FEATURE_IMPACTS} onChange={setImpact} />

          <FilterField label="Description" required className="col-span-2">
            {/* Submitting rewrites this into a title and description. The
                tidy-up button only fixes spelling and keeps the words yours. */}
            <div className="relative">
              <Textarea
                value={description}
                placeholder="What would you like, and what problem does it solve?"
                maxLength={1000}
                aria-invalid={descriptionInvalid || undefined}
                className={cn(FIELD_INPUT, 'min-h-[120px] pr-10', descriptionInvalid && FIELD_INVALID_INPUT)}
                onChange={(e) => setDescription(e.target.value)}
              />
              <AiPolishButton value={description} onAccept={setDescription} className="absolute top-2 right-2" />
            </div>
          </FilterField>

          <FeatureRequestDocuments featureRequestId={null} pending={pendingDocuments} onPendingChange={setPendingDocuments} />
        </form>
    </>
  )
}
