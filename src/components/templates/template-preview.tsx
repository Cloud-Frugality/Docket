import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { EmptyState } from '@/components/shared/empty-state'
import { CURRENCY_SYMBOLS, EDIT_MODE_LABELS } from '@/lib/constants'
import { useOrgLocale } from '@/hooks/use-org-locale'
import { fillPlaceholders } from '@/lib/template-preview'
import type { TemplateSection } from '@/lib/api/templates'
import type { FieldView } from '@/lib/template-fields'

// The document's type, on the app's tokens. react-markdown renders no raw HTML
// (it is not enabled), so a body cannot inject markup into the preview.
export const MARKDOWN: Components = {
  h1: ({ children }) => <h3 className="mt-4 text-panel-heading text-foreground">{children}</h3>,
  h2: ({ children }) => <h4 className="mt-4 text-dialog-heading text-foreground">{children}</h4>,
  h3: ({ children }) => <h5 className="mt-3 text-label font-medium text-foreground">{children}</h5>,
  p: ({ children }) => <p className="mt-2 text-body leading-relaxed text-foreground">{children}</p>,
  ul: ({ children }) => <ul className="mt-2 list-disc pl-6 text-body text-foreground">{children}</ul>,
  ol: ({ children }) => <ol className="mt-2 list-decimal pl-6 text-body text-foreground">{children}</ol>,
  li: ({ children }) => <li className="mt-1">{children}</li>,
  blockquote: ({ children }) => <blockquote className="mt-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary underline">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="mt-3 overflow-x-auto rounded-card border border-border">
      <table className="w-full border-collapse text-label">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-l border-border bg-card px-3 py-1.5 text-left font-normal first:border-l-0">{children}</th>,
  td: ({ children }) => <td className="border-b border-l border-border px-3 py-1.5 first:border-l-0">{children}</td>,
  code: ({ children }) => <code className="rounded-badge bg-surface-raised px-1 text-label">{children}</code>,
}

/**
 * The template as a document, its placeholders filled with sample values.
 * Loaded on demand so the Markdown renderer stays out of the first download.
 */
export default function TemplatePreview({ sections, fields }: { sections: readonly TemplateSection[]; fields: readonly FieldView[] }) {
  const locale = useOrgLocale()
  const symbol = CURRENCY_SYMBOLS[locale.defaultCurrency] ?? locale.defaultCurrency
  if (sections.length === 0) return <EmptyState title="Nothing to preview yet." hint="Add a section to the template." />
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-card border border-border bg-card px-8 py-6">
      {sections.map((s) => {
        const notes = [
          EDIT_MODE_LABELS[s.edit_mode],
          s.edit_mode === 'removable' && !s.default_included && 'Left out by default',
          s.include_if && `Only when ${fields.find((f) => f.key === s.include_if!.field)?.label ?? s.include_if.field} is "${s.include_if.equals}"`,
        ].filter(Boolean)
        return (
          <section key={s.key}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-1">
              <h2 className="text-dialog-heading text-foreground">{s.title}</h2>
              <span className="text-helper text-muted-foreground">{notes.join(' · ')}</span>
            </div>
            {s.body.trim() ? (
              <Markdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>
                {fillPlaceholders(s.body, fields, symbol)}
              </Markdown>
            ) : (
              <p className="mt-2 text-body text-muted-foreground">This section is empty.</p>
            )}
          </section>
        )
      })}
    </article>
  )
}
