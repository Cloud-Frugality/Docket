import { cn } from '@/lib/utils'

// A letter on its format's colour, close to what people know these files by.
// There are more kinds than colours, so it is the letter and colour together
// that tell two apart.
const MARKS: Record<string, { letter: string; tone: string }> = {
  PDF: { letter: 'P', tone: 'text-tag-red' },
  Word: { letter: 'W', tone: 'text-tag-blue' },
  Excel: { letter: 'X', tone: 'text-tag-green' },
  PowerPoint: { letter: 'P', tone: 'text-tag-orange' },
  OpenDocument: { letter: 'O', tone: 'text-tag-teal' },
  'Rich Text and Markdown': { letter: 'R', tone: 'text-tag-purple' },
  Visio: { letter: 'V', tone: 'text-tag-blue' },
  'Draw.io': { letter: 'D', tone: 'text-tag-amber' },
  Project: { letter: 'M', tone: 'text-tag-green' },
  Email: { letter: '@', tone: 'text-tag-teal' },
  Images: { letter: 'I', tone: 'text-tag-pink' },
  'Text and CSV': { letter: 'T', tone: 'text-tag-purple' },
  'Data Files': { letter: '#', tone: 'text-tag-pink' },
}

/** A small mark for a file's format, as `fileFormat` names it. */
export function FileTypeIcon({ format, className }: { format: string; className?: string }) {
  const mark = MARKS[format]
  return (
    <svg
      viewBox="0 0 16 16"
      width={16}
      height={16}
      role="img"
      aria-label={format}
      className={cn('shrink-0', mark?.tone ?? 'text-muted-foreground', className)}
    >
      <rect width="16" height="16" rx="3" fill="currentColor" />
      {mark && (
        <text x="8" y="12" textAnchor="middle" fontSize="10" fontWeight="700" className="fill-card">
          {mark.letter}
        </text>
      )}
    </svg>
  )
}
