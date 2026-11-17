import { useEffect, useState } from 'react'
import { notifyError } from '@/lib/notify'
import { useLocation } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ImagePlus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Textarea } from '@/components/ui/textarea'
import {
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  SelectField,
  useResetOnOpen,
} from '@/components/shared/dialog-form'
import { AiPolishButton } from '@/components/shared/ai-polish'
import { FilterField } from '@/components/shared/filter-drawer'
import { PanelHeading } from '@/components/settings/panel-heading'
import { DropZone, readAsBase64 } from '@/components/shared/documents-field'
import { type StatusTone } from '@/components/shared/status-dot'
import { BROWSERS, BUG_LOCATIONS, BUG_SEVERITIES, DEFECT_TYPES } from '@/lib/constants'
import { useCreateBugReport } from '@/hooks/use-bugs'

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024

// High and Critical share the red tone. The label tells them apart.
const SEVERITY_TONE: Record<string, StatusTone> = {
  Low: 'success',
  Medium: 'warning',
  High: 'error',
  Critical: 'error',
}

const schema = z.object({
  // Location and Defect Type start unselected and are required.
  location: z.enum(BUG_LOCATIONS, { error: 'Select a location.' }),
  defectType: z.enum(DEFECT_TYPES, { error: 'Select a defect type.' }),
  severity: z.enum(BUG_SEVERITIES),
  browser: z.enum(BROWSERS),
  description: z.string().trim().min(1, 'Describe what went wrong.').max(1000, 'Description must be 1000 characters or fewer.'),
})

type FormValues = z.infer<typeof schema>

// The record needs a title and the server rejects a blank one. Take the
// description's first line, capped well under the server's 200 characters so
// it reads as a heading.
function titleFromDescription(description: string) {
  const firstLine = description.trim().split('\n')[0].trim() || description.trim()
  return firstLine.length > 120 ? `${firstLine.slice(0, 119)}\u2026` : firstLine
}

// Best-effort read of the user agent, so Browser starts correct. Order matters:
// Edge's UA also contains "Chrome", and Chrome's also contains "Safari".
function detectBrowser(): FormValues['browser'] {
  const ua = navigator.userAgent
  if (ua.includes('Edg/')) return 'Edge'
  if (ua.includes('Firefox/')) return 'Firefox'
  if (ua.includes('Chrome/')) return 'Chrome'
  if (ua.includes('Safari/')) return 'Safari'
  return 'Other'
}

// Same precedence as detectBrowser. Safari's real version is in Version/, not
// the WebKit Safari/ build. Empty when it can't be read.
function detectBrowserVersion(): string {
  const ua = navigator.userAgent
  const match =
    ua.match(/Edg\/([\d.]+)/) ||
    ua.match(/Firefox\/([\d.]+)/) ||
    ua.match(/Chrome\/([\d.]+)/) ||
    ua.match(/Version\/([\d.]+)/) ||
    null
  return match ? match[1] : ''
}

// Anything the reporter can't be expected to know (route, user agent,
// viewport, who they are, the reference) is captured for them.
export function LogBugPanel({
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
  const { pathname } = useLocation()
  const createBug = useCreateBugReport()
  const [screenshot, setScreenshot] = useState<File | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      location: undefined,
      defectType: undefined,
      severity: 'Medium',
      browser: 'Chrome',
      description: '',
    },
  })
  const errors = form.formState.errors
  // Doesn't change within a page load, so it isn't re-read on open.
  const browserVersion = detectBrowserVersion()

  // Re-seeded on each open, since the reporter may have moved page since.
  useResetOnOpen(open, () => {
    form.reset({
      location: undefined,
      defectType: undefined,
      severity: 'Medium',
      browser: detectBrowser(),
      description: '',
    })
    setScreenshot(null)
  })

  const value = JSON.stringify([form.watch(), screenshot?.name ?? null])
  const pending = createBug.isPending
  useEffect(() => onStateChange(value, pending), [onStateChange, value, pending])

  async function onSubmit(values: FormValues) {
    try {
      const encoded = screenshot
        ? { contentType: screenshot.type, dataBase64: await readAsBase64(screenshot) }
        : undefined

      await createBug.mutateAsync({
        ...values,
        title: titleFromDescription(values.description),
        screenshot: encoded,
        route: pathname,
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
      })

      onDone()
    } catch (error) {
      notifyError(error instanceof Error ? error.message : 'Unable to log the defect.')
    }
  }

  return (
    <>
      <PanelHeading
        title="Log a Defect"
        hint="Describe what went wrong. The page, your browser and your details are captured for you."
      />

        {/* An empty submit flags the fields inline, so no error toast. */}
        <form
          id={formId}
          className="grid grid-cols-2 content-start gap-4"
          onSubmit={form.handleSubmit(onSubmit)}
        >
            <FormSection label="Defect Details" />
            <SelectField
              id="location"
              label="Location"
              required
              placeholder="Select Location"
              value={form.watch('location')}
              invalid={!!errors.location}
              options={BUG_LOCATIONS}
              onChange={(v) => form.setValue('location', v as FormValues['location'], { shouldValidate: true })}
            />
            <SelectField
              id="defectType"
              label="Defect Type"
              required
              placeholder="Select a Type"
              value={form.watch('defectType')}
              invalid={!!errors.defectType}
              options={DEFECT_TYPES}
              onChange={(v) => form.setValue('defectType', v as FormValues['defectType'], { shouldValidate: true })}
            />
            <SelectField
              id="severity"
              label="Severity"
              value={form.watch('severity')}
              options={BUG_SEVERITIES}
              tones={SEVERITY_TONE}
              onChange={(v) => form.setValue('severity', v as FormValues['severity'])}
            />
            <FormSection label="Browser and Version" />
            <SelectField
              id="browser"
              label="Browser"
              value={form.watch('browser')}
              options={BROWSERS}
              onChange={(v) => form.setValue('browser', v as FormValues['browser'])}
              // A version means detection worked, so lock the field. Otherwise
              // the reporter picks.
              disabled={!!browserVersion}
            />

            {/* Display only. The version already reaches the server in the user agent. */}
            <FilterField label="Version">
              <div className="flex h-row items-center rounded-input border border-input-locked-border bg-input-bg px-2.5 text-body text-input-locked-text">
                {browserVersion || 'Unknown'}
              </div>
            </FilterField>

            <FormSection label="Description and Screenshot" />
            <FilterField label="Description" required className="col-span-2">
              <div className="relative">
                <Textarea
                  id="description"
                  rows={3}
                  placeholder="What happened, and what did you expect instead?"
                  maxLength={1000}
                  aria-invalid={!!errors.description}
                  className={cn(FIELD_INPUT, 'min-h-[150px] pr-10', errors.description && FIELD_INVALID_INPUT)}
                  {...form.register('description')}
                />
                {/* react-hook-form owns this field, so it has to be told the
                    text is dirty and needs validating. */}
                <AiPolishButton
                  value={form.watch('description') ?? ''}
                  onAccept={(next) =>
                    form.setValue('description', next, { shouldDirty: true, shouldValidate: true })
                  }
                  className="absolute top-2 right-2"
                />
              </div>
            </FilterField>

            <FilterField label="Screenshot" className="col-span-2">
              <ScreenshotField file={screenshot} onChange={setScreenshot} />
            </FilterField>
        </form>
    </>
  )
}

// The shared upload box until an image is chosen, then its name with a way to remove it.
function ScreenshotField({ file, onChange }: { file: File | null; onChange: (file: File | null) => void }) {
  function accept(candidate: File | undefined) {
    if (!candidate) return
    if (!ACCEPTED_IMAGE_TYPES.includes(candidate.type)) {
      notifyError('Only PNG, JPEG, GIF or WebP images can be attached.')
      return
    }
    if (candidate.size > MAX_SCREENSHOT_BYTES) {
      notifyError('The image must be 4MB or smaller.')
      return
    }
    onChange(candidate)
  }

  // No thumbnail: a screenshot of the app shows nothing the reporter can't
  // already see.
  if (file) {
    return (
      <div className="flex items-center gap-3 rounded-input border border-input bg-input-bg px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-body">{file.name}</div>
          <div className="text-helper text-muted-foreground">{(file.size / 1024).toFixed(0)} KB</div>
        </div>
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label="Remove screenshot"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-badge text-muted-foreground hover:text-foreground"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
    )
  }

  return (
    <DropZone
      title="Add a screenshot"
      hint="Click to choose an image, or drag one here. PNG, JPEG, GIF or WebP, up to 4MB."
      accept={ACCEPTED_IMAGE_TYPES.join(',')}
      icon={ImagePlus}
      onFiles={(files) => accept(files?.[0])}
    />
  )
}
