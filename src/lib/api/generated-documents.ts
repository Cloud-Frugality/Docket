import { invokeMutation, invokeQuery } from '@/lib/api/invoke'
import type { ApprovalStep, EditMode, GeneratedDocumentStatus } from '@/lib/constants'
import type { IncludeIf, TemplateField } from '@/lib/api/templates'
import type { LegalEntity } from '@/types/entities'

const FN = 'generated_document_administration' as const

export interface GeneratedDocument {
  id: string
  teamId: string
  teamName: string
  title: string
  referenceNumber: string
  status: GeneratedDocumentStatus
  currency: string
  clientId: string | null
  clientName: string
  engagementId: string | null
  engagementName: string
  /** Its client or engagement is archived. */
  recordArchived: boolean
  categoryName: string
  templateName: string
  createdBy: string | null
  createdByDisplayName: string
  createdAtUtc: string
  updatedAtUtc: string
}

export interface DocumentSection {
  id: string
  key: string
  title: string
  text: string
  /** As the template filled it, before anyone changed it. */
  originalText: string
  /** The text with its tables drawn, for reading. */
  displayText: string
  editMode: EditMode
  isIncluded: boolean
  /** Set once an admin unlocked a locked section for this document. */
  unlockedByDisplayName: string | null
  unlockedAtUtc: string | null
  unlockReason: string | null
}

export interface GeneratedDocumentDetail {
  document: GeneratedDocument & {
    ourEntity: LegalEntity | null
    clientEntity: LegalEntity | null
    canDelete: boolean
  }
  sections: DocumentSection[]
}

/** A published template a new document can use. */
export interface GenerationTemplate {
  id: string
  name: string
  description: string
  scope: 'organisation' | 'team'
  categoryName: string
  engagementTypeId: string | null
  requiresClient: boolean
  requiresEngagement: boolean
  version: number
}

/** What the form asks for, from the template's latest version. */
export interface GenerationForm {
  version: number
  fields: TemplateField[]
  sections: { key: string; title: string; editMode: EditMode; defaultIncluded: boolean; includeIf: IncludeIf | null }[]
}

export type FieldValue = string | number | boolean | string[] | Record<string, string | number>[] | null

export interface CreateDocumentInput {
  templateId: string
  teamId: string
  clientId: string | null
  engagementId: string | null
  title: string
  currency: string
  values: Record<string, FieldValue>
  /** On or off for each removable section. */
  sections: Record<string, boolean>
}

export interface GeneratedDocumentFilters {
  search: string
  teamIds: string[]
  statuses: string[]
  clientIds?: string[]
  engagementIds?: string[]
  engagementTypeIds?: string[]
  categoryIds?: string[]
  authorIds?: string[]
  /** Started on or after, yyyy-MM-dd. */
  from?: string
  /** Started on or before, yyyy-MM-dd. */
  to?: string
  clientId?: string
  engagementId?: string
}

export function listGeneratedDocuments(filters: GeneratedDocumentFilters, offset: number, limit: number) {
  return invokeQuery<{ documents: GeneratedDocument[]; total: number }>(FN, {
    search: filters.search || undefined,
    teamIds: filters.teamIds.join(',') || undefined,
    statuses: filters.statuses.join(',') || undefined,
    clientIds: filters.clientIds?.join(',') || undefined,
    engagementIds: filters.engagementIds?.join(',') || undefined,
    engagementTypeIds: filters.engagementTypeIds?.join(',') || undefined,
    categoryIds: filters.categoryIds?.join(',') || undefined,
    authorIds: filters.authorIds?.join(',') || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    clientId: filters.clientId,
    engagementId: filters.engagementId,
    offset: String(offset),
    limit: String(limit),
  })
}

type Option = { value: string; label: string }

/** What the Documents filters can offer, from the documents the caller can see. */
export interface GeneratedDocumentFacets {
  teams: Option[]
  clients: Option[]
  engagements: Option[]
  engagementTypes: Option[]
  categories: Option[]
  authors: Option[]
}

export function getGeneratedDocumentFacets() {
  return invokeQuery<GeneratedDocumentFacets>(FN, { resource: 'facets' })
}

export interface DocumentDashboard {
  byStatus: Partial<Record<GeneratedDocumentStatus, number>>
  /** Oldest month first, yyyy-MM. */
  perMonth: { month: string; counts: Record<string, number> }[]
  averageDaysToApproval: number | null
  approvedCount: number
  awaitingMe: (GeneratedDocument & { step: ApprovalStep })[]
  /** The current team's latest. */
  recent: GeneratedDocument[]
}

export function getDocumentDashboard(teamId: string | null) {
  return invokeQuery<DocumentDashboard>(FN, { resource: 'dashboard', teamId: teamId ?? undefined })
}

export function getGeneratedDocument(documentId: string) {
  return invokeQuery<GeneratedDocumentDetail>(FN, { resource: 'document', documentId })
}

export function listGenerationTemplates(teamId: string, engagementTypeId: string | null) {
  return invokeQuery<{ templates: GenerationTemplate[] }>(FN, {
    resource: 'templates',
    teamId,
    engagementTypeId: engagementTypeId ?? undefined,
  }).then((r) => r.templates)
}

export function getGenerationForm(templateId: string) {
  return invokeQuery<GenerationForm>(FN, { resource: 'form', templateId })
}

export function createDocument(input: CreateDocumentInput) {
  return invokeMutation<{ message: string; id: string; referenceNumber: string }>(FN, 'create', { ...input })
}

export function deleteDraft(documentId: string) {
  return invokeMutation<{ message: string }>(FN, 'delete_draft', { documentId })
}
