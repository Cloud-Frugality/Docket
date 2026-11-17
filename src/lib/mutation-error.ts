import { notifyError } from '@/lib/notify'

// Mutation failures are reported here, from the hook's onError, not at each call
// site. The server's message wins; the fallback covers everything else. Form
// hooks leave errors to their dialogs, which show them beside the field errors.
// Despite the name, the message shows in the open drawer when there is one.
export function mutationErrorToast(fallback: string) {
  return (error: unknown) => notifyError(error instanceof Error ? error.message : fallback)
}
