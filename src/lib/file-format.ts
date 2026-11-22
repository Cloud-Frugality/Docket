import { UPLOAD_FILE_TYPES } from '@/lib/upload-rules'

/** The kind of file a stored content type is, as the upload setting names it; anything else is a plain file. */
export function fileFormat(contentType: string): string {
  return UPLOAD_FILE_TYPES.find((t) => (Object.values(t.files) as string[]).includes(contentType))?.label ?? 'File'
}

export function fileSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}
