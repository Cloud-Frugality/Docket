import { useTeamsOverview } from '@/hooks/use-teams'
import { DEFAULT_UPLOAD_MAX_MB, DEFAULT_UPLOAD_TYPES, type UploadRules } from '@/lib/upload-rules'

/**
 * The kinds of file and the size the organisation allows. The usual rules
 * stand in until they load; the server checks every upload whatever this says.
 */
export function useUploadRules(): UploadRules {
  const organisation = useTeamsOverview().data?.organisation
  return {
    types: organisation?.uploadTypes ?? DEFAULT_UPLOAD_TYPES,
    maxMb: organisation?.uploadMaxMb ?? DEFAULT_UPLOAD_MAX_MB,
  }
}
