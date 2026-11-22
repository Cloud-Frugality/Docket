// What may be uploaded: the kinds of file the organisation allows and how big
// one may be. Mirrors supabase/functions/_shared/upload-rules.ts, which is the
// one that counts (drift-tested). This copy saves a round trip to be told no.
//
// A file's kind is read from the end of its name, not from the content type a
// browser reports: browsers give a Visio or draw.io file no type at all, or a
// different one from machine to machine. Each ending has the one content type
// the file is stored under.

/** Every kind of file that can be allowed. Nothing that runs, and no archives. */
export const UPLOAD_FILE_TYPES = [
  { key: 'pdf', label: 'PDF', files: { pdf: 'application/pdf' } },
  {
    key: 'word',
    label: 'Word',
    files: { doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  },
  {
    key: 'excel',
    label: 'Excel',
    files: { xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  },
  {
    key: 'powerpoint',
    label: 'PowerPoint',
    files: { ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  },
  {
    key: 'opendocument',
    label: 'OpenDocument',
    files: {
      odt: 'application/vnd.oasis.opendocument.text',
      ods: 'application/vnd.oasis.opendocument.spreadsheet',
      odp: 'application/vnd.oasis.opendocument.presentation',
    },
  },
  { key: 'richtext', label: 'Rich Text and Markdown', files: { rtf: 'application/rtf', md: 'text/markdown' } },
  { key: 'visio', label: 'Visio', files: { vsd: 'application/vnd.visio', vsdx: 'application/vnd.ms-visio.drawing' } },
  { key: 'drawio', label: 'Draw.io', files: { drawio: 'application/vnd.jgraph.mxfile' } },
  { key: 'project', label: 'Project', files: { mpp: 'application/vnd.ms-project' } },
  { key: 'email', label: 'Email', files: { msg: 'application/vnd.ms-outlook', eml: 'message/rfc822' } },
  {
    key: 'image',
    label: 'Images',
    files: { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' },
  },
  { key: 'text', label: 'Text and CSV', files: { txt: 'text/plain', csv: 'text/csv' } },
  { key: 'data', label: 'Data Files', files: { json: 'application/json', xml: 'application/xml' } },
] as const

/** The most a single file can ever be, whatever the organisation picks. */
export const UPLOAD_MAX_MB_CEILING = 50

export const DEFAULT_UPLOAD_TYPES = ['pdf', 'word', 'excel']
export const DEFAULT_UPLOAD_MAX_MB = 25

/** The sizes the setting offers, the last being the ceiling. */
export const UPLOAD_MAX_MB_CHOICES = [5, 10, 20, 25, 30, 40, UPLOAD_MAX_MB_CEILING]

export interface UploadRules {
  /** Keys of UPLOAD_FILE_TYPES. */
  types: string[]
  maxMb: number
}

/**
 * The kind a file is and the content type it is stored under, from the end
 * of its name. Null when its name ends in nothing that can be allowed.
 */
export function uploadKindOf(fileName: string): { key: string; contentType: string } | null {
  const dot = fileName.lastIndexOf('.')
  const ending = dot < 0 ? '' : fileName.slice(dot + 1).trim().toLowerCase()
  for (const type of UPLOAD_FILE_TYPES) {
    const contentType = (type.files as Record<string, string>)[ending]
    if (contentType) return { key: type.key, contentType }
  }
  return null
}

/** What a file picker is told to offer: ".pdf,.doc,.docx". */
export function uploadAccept(types: readonly string[]): string {
  return UPLOAD_FILE_TYPES.filter((t) => types.includes(t.key))
    .flatMap((t) => Object.keys(t.files).map((ending) => `.${ending}`))
    .join(',')
}

/** The kinds picked as a phrase: "PDF, Word or Excel". */
export function uploadTypesPhrase(types: readonly string[]): string {
  const labels: string[] = UPLOAD_FILE_TYPES.filter((t) => types.includes(t.key)).map((t) => t.label)
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}` : (labels[0] ?? '')
}

/** What a file must be, as the upload box says it: "PDF, Word or Excel, up to 25MB each." */
export function uploadHint(rules: UploadRules): string {
  return `${uploadTypesPhrase(rules.types)}, up to ${rules.maxMb}MB each.`
}

/** Why one file can't be uploaded, or null when it can. */
export function uploadRefusal(file: { name: string; size: number }, rules: UploadRules): string | null {
  const kind = uploadKindOf(file.name)
  if (!kind || !rules.types.includes(kind.key)) return `${file.name} is not a supported file type.`
  if (file.size > rules.maxMb * 1024 * 1024) return `${file.name} is over the ${rules.maxMb}MB limit.`
  return null
}
