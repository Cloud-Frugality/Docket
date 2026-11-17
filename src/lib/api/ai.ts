import { invokeMutation, invokeQuery } from '@/lib/api/invoke'

const FN = 'ai_administration'

/**
 * Text assistance. The API key never reaches the browser: the edge function
 * holds it as a secret and is the only route to the model.
 */

export interface AiSettings {
  /** The organisation in its own words, which the model reads as context. */
  orgContext: string
  /** Whether the API key is set, so the UI never offers a button that would fail. */
  configured: boolean
}

export function getAiSettings() {
  return invokeQuery<AiSettings>(FN, { action: 'settings' })
}

export function saveAiSettings(orgContext: string) {
  return invokeMutation<{ orgContext: string }>(FN, 'save_settings', { orgContext })
}

/** This person's own choice about being offered a tidy-up when they save. */
export function getAiPreference() {
  return invokeQuery<{ polishOnSave: boolean }>(FN, { action: 'preference' })
}

export function setAiPreference(polishOnSave: boolean) {
  return invokeMutation<{ polishOnSave: boolean }>(FN, 'set_preference', { polishOnSave })
}

/** A sentence or a name. They need different rules: the prose rules forbid
 *  changing names, which is no use on a field that is one. */
export type PolishKind = 'text' | 'name'

export function polishText(input: { text: string; kind?: PolishKind }) {
  return invokeMutation<{ text: string }>(FN, 'polish', input)
}
