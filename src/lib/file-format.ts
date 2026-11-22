/** PDF, Word or Excel, from the stored content type; any other kind reads as a plain file. */
export function fileFormat(contentType: string) {
  if (contentType.includes('pdf')) return 'PDF'
  if (contentType.includes('word')) return 'Word'
  if (contentType.includes('sheet') || contentType.includes('excel')) return 'Excel'
  return 'File'
}

export function fileSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}
