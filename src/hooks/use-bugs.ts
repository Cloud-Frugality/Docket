import { useMutation } from '@tanstack/react-query'
import { createBugReport, type CreateBugReportInput } from '@/lib/api/bugs'

// Nothing in the app reads bug reports back (they're triaged in Supabase), so
// there's no query to invalidate here.
export function useCreateBugReport() {
  return useMutation({
    mutationFn: (input: CreateBugReportInput) => createBugReport(input),
  })
}
