import { useMutation, useQuery } from '@tanstack/react-query'
import { getAiPreference, getAiSettings, polishText, saveAiSettings, setAiPreference } from '@/lib/api/ai'
import { mutationErrorToast } from '@/lib/mutation-error'
import { QK } from '@/lib/query-keys'
import { useInvalidatingMutation } from '@/hooks/use-invalidating-mutation'

/**
 * The organisation's description, and whether the key is set. `configured`
 * hides the tidy-up button when it would only fail. Cached long because an
 * administrator rarely changes it.
 */
export function useAiSettings(enabled = true) {
  return useQuery({
    queryKey: [QK.aiSettings],
    queryFn: getAiSettings,
    staleTime: 60 * 60 * 1000,
    enabled,
  })
}

export function useSaveAiSettings() {
  return useInvalidatingMutation(
    [[QK.aiSettings]],
    saveAiSettings,
    'Unable to save the description.',
  )
}

/** This person's own choice about being offered a tidy-up when they save. */
export function useAiPreference(enabled = true) {
  return useQuery({
    queryKey: [QK.aiPreference],
    queryFn: getAiPreference,
    staleTime: 60 * 60 * 1000,
    enabled,
  })
}

export function useSetAiPreference() {
  return useInvalidatingMutation(
    [[QK.aiPreference]],
    setAiPreference,
    'Unable to save that preference.',
  )
}

/**
 * Not cached: asking twice is a new question. It toasts its own failures
 * because each one is something the person can act on or wait out.
 */
export function usePolishText() {
  return useMutation({
    mutationFn: polishText,
    onError: mutationErrorToast('Could not tidy that up.'),
  })
}
