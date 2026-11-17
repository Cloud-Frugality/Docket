import { useMutation, useQueryClient } from '@tanstack/react-query'
import { mutationErrorToast } from '@/lib/mutation-error'

/**
 * Run the call, invalidate the named keys on success, toast on failure.
 * Mutations that need more stay written out, where their differences show.
 */
export function useInvalidatingMutation<TVars, TData>(
  keys: readonly (readonly unknown[])[],
  fn: (vars: TVars) => Promise<TData>,
  failure: string,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    // Returned, so the mutation only finishes once the lists have refetched and
    // `await mutateAsync()` never hands a caller the stale list.
    onSuccess: () => Promise.all(keys.map((key) => queryClient.invalidateQueries({ queryKey: key }))),
    onError: mutationErrorToast(failure),
  })
}
