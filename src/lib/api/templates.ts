import { invokeMutation, invokeQuery, uploadToSignedUrl } from '@/lib/api/invoke'
import type { EditMode, TemplateFieldType, TemplateStatus } from '@/lib/constants'

const FN = 'template_administration' as const

// Sections and fields keep the server's snake_case: they are the body as stored
// and frozen into versions, and the editor sends them straight back.

export type TemplateScope = 'organisation' | 'team'

export interface TemplateSummary {
  id: string
  name: string
  description: string
  scope: TemplateScope
  teamId: string | null
  teamName: string
  documentCategoryId: string | null
  documentCategoryName: string
  engagementTypeId: string | null
  engagementTypeName: string
  requiresClient: boolean
  requiresEngagement: boolean
  status: TemplateStatus
  /** The latest published version; 0 before the first publish. */
  currentVersion: number
  /** The draft differs from the latest published version. */
  hasUnpublishedChanges: boolean
  forkedFromTemplateId: string | null
  forkedFromVersion: number | null
  /** Made from a Word file, which then owns its text and fields. */
  fromWord: boolean
  sourceFileName: string
  updatedAtUtc: string
  updatedByDisplayName: string
  /** Whether this caller may change it (the server re-checks). */
  canEdit: boolean
}

export interface IncludeIf {
  field: string
  equals: string
}

export interface TemplateSection {
  key: string
  title: string
  body: string
  edit_mode: EditMode
  default_included: boolean
  include_if: IncludeIf | null
}

export interface TableColumn {
  key: string
  label: string
  type: 'text' | 'number' | 'currency' | 'select' | 'date'
  options?: string[]
  source?: 'rate_card_roles' | 'rate_card_levels'
}

export interface TableConfig {
  columns: TableColumn[]
  allow_add_rows: boolean
  min_rows: number
  show_totals: string[]
}

export interface TemplateField {
  key: string
  label: string
  type: TemplateFieldType
  required: boolean
  default_value: string
  help_text: string
  options: string[]
  config: Partial<TableConfig>
  sort_order: number
  is_orphaned: boolean
}

export interface TemplateDraft {
  template: TemplateSummary
  sections: TemplateSection[]
  fields: TemplateField[]
}

export interface PublishPreview {
  nextVersion: number
  /** What publishing changes, one line each. */
  changes: string[]
  /** Why it cannot publish yet; empty when it can. */
  blockers: string[]
}

export interface TemplateVersion {
  version: number
  publishedAtUtc: string
  publishedByDisplayName: string
}

export interface DocumentCategory {
  id: string
  name: string
  /** The short code reference numbers use, such as SOW. */
  code: string
  sortOrder: number
  isActive: boolean
  templateCount: number
  /** The engagement types it's offered for; none means all of them. */
  engagementTypeIds: string[]
  /** The business units it's offered to; none means all of them. */
  businessUnitIds: string[]
}

export interface TemplateDetailsInput {
  name: string
  description: string
  documentCategoryId: string | null
  engagementTypeId: string | null
  requiresClient: boolean
  requiresEngagement: boolean
}

export interface CreateTemplateInput extends TemplateDetailsInput {
  scope: TemplateScope
  teamId: string | null
  /** The uploaded Word file the template is read from. */
  sourcePath: string
  sourceFileName: string
}

/** What an uploaded Word file holds, read by the server. */
export interface WordReading {
  sections: { key: string; title: string; body: string }[]
  fields: { key: string; label: string; type: TemplateFieldType; required: boolean; options: string[] }[]
  /** Placeholders the app fills from the record. */
  builtins: string[]
  /** Anything that stops the file being used. */
  problems: string[]
}

/** Uploads a Word file for a template and returns where it landed. */
export async function uploadTemplateFile(file: File) {
  const { path, token } = await invokeMutation<{ path: string; token: string }>(FN, 'file_upload_url', {
    fileName: file.name,
    sizeBytes: file.size,
  })
  await uploadToSignedUrl('template-files', path, token, file)
  return path
}

export function readTemplateFile(path: string) {
  return invokeMutation<WordReading>(FN, 'read_file', { path })
}

export function replaceTemplateFile(templateId: string, path: string, fileName: string) {
  return invokeMutation<{ message: string }>(FN, 'replace_file', { templateId, path, fileName })
}

export interface SaveDraftInput {
  sections: TemplateSection[]
  /** Metadata edits by field key; the body decides which fields exist. */
  fieldEdits: Record<string, Omit<TemplateField, 'key' | 'sort_order' | 'is_orphaned'>>
  /** Orphaned fields the author confirmed deleting. */
  deleteFieldKeys: string[]
  /** The live fields' order, when the author moved any. */
  fieldOrder?: string[]
}

export function listTemplates() {
  return invokeQuery<{ templates: TemplateSummary[] }>(FN).then((r) => r.templates)
}

export function getTemplate(templateId: string) {
  return invokeQuery<TemplateDraft>(FN, { resource: 'template', templateId })
}

export function getPublishPreview(templateId: string) {
  return invokeQuery<PublishPreview>(FN, { resource: 'publish_preview', templateId })
}

export function listTemplateVersions(templateId: string) {
  return invokeQuery<{ versions: TemplateVersion[] }>(FN, { resource: 'versions', templateId }).then((r) => r.versions)
}

export function listDocumentCategories() {
  return invokeQuery<{ categories: DocumentCategory[] }>(FN, { resource: 'categories' }).then((r) => r.categories)
}

export function createTemplate(input: CreateTemplateInput) {
  return invokeMutation<{ message: string; id: string }>(FN, 'create', input)
}

export function updateTemplateDetails(templateId: string, input: TemplateDetailsInput) {
  return invokeMutation<{ message: string }>(FN, 'update_details', { templateId, ...input })
}

export function saveTemplateDraft(templateId: string, input: SaveDraftInput) {
  return invokeMutation<{ message: string; fields: TemplateField[] }>(FN, 'save_draft', { templateId, ...input })
}

export function publishTemplate(templateId: string) {
  return invokeMutation<{ message: string; version: number }>(FN, 'publish', { templateId })
}

export function setTemplateArchived(templateId: string, archived: boolean) {
  return invokeMutation<{ message: string }>(FN, 'set_archived', { templateId, archived })
}

export function deleteTemplate(templateId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete', { templateId })
}

export function saveDocumentCategory(input: {
  categoryId?: string
  name: string
  code: string
  isActive?: boolean
  engagementTypeIds: string[]
  businessUnitIds: string[]
}) {
  return invokeMutation<{ message: string; id?: string }>(FN, 'save_category', input)
}

/** Refused while anything uses it. */
export function deleteDocumentCategory(categoryId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_category', { categoryId })
}
