import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js'
import type { DocumentMetadata } from '@/lib/document-types'
import { supabase } from '@/lib/supabase'
import { tr } from '@/lib/terms'
import { uploadKindOf } from '@/lib/upload-rules'

// Every Edge Function reads with a GET and query params, and mutates with a POST
// naming an action.
export type FunctionName =
  // Preferences that follow the user between machines.
  | 'preference_administration'
  | 'client_administration'
  | 'engagement_administration'
  // A person and their login are one profiles row.
  | 'people_administration'
  // The in-product bug log.
  | 'bug_administration'
  // Feature requests and their one-vote-per-user board.
  | 'feature_request_administration'
  // Access roles, their permissions and who holds them.
  | 'access_role_administration'
  // The Documents page, and a stored file's approval, hold and retention.
  | 'document_administration'
  // The organisation, its teams and who is in each.
  | 'team_administration'

// supabase-js reports any non-2xx as "Edge Function returned a non-2xx status
// code" and leaves the function's real reason in the body, so pull it out.
// Falls back to the original error if the body isn't the usual { error } shape.
async function withFunctionMessage(error: unknown): Promise<unknown> {
  // The request never reached the function, and the library's own message
  // gives the person nothing to do.
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    return new Error('Could not reach the server. Check your connection and try again.')
  }
  if (!(error instanceof FunctionsHttpError)) return error
  try {
    const body = await error.context.json()
    // The functions write "client" and "engagement"; the organisation may not.
    // The status rides along, so an upload can tell "slow down" from a refusal.
    if (typeof body?.error === 'string') return Object.assign(new Error(tr(body.error)), { status: error.context?.status })
  } catch {
    // fall through: no readable body
  }
  // A bare 401 from the gateway means the session died, say on a laptop that
  // slept through the refresh. Dialogs stay open on a failed save, so nothing
  // typed is lost.
  if (error.context?.status === 401) {
    return new Error('Your session has expired. Sign in again in another tab, then retry.')
  }
  return error
}

export async function invokeQuery<T>(
  fn: FunctionName,
  params?: Record<string, string | undefined>,
): Promise<T> {
  const query = params
    ? '?' +
      new URLSearchParams(
        Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined),
      ).toString()
    : ''
  const { data, error } = await supabase.functions.invoke<T>(`${fn}${query}`, { method: 'GET' })
  if (error) throw await withFunctionMessage(error)
  return data as T
}

// Every mutation is a POST naming its action, and the action alone decides the
// handler and the permission on the server.
export async function invokeMutation<T>(fn: FunctionName, action: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(fn, {
    method: 'POST',
    body: { action, ...body },
  })
  if (error) throw await withFunctionMessage(error)
  return data as T
}

// Uploading many files at once outruns the per-person limit. An upload waits
// and goes again rather than fail halfway through a folder.
async function invokeUploadStep<T>(fn: FunctionName, action: string, body: object): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await invokeMutation<T>(fn, action, body)
    } catch (error) {
      if ((error as { status?: number }).status !== 429 || tries >= 20) throw error
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
  }
}

/** A file's bytes into a bucket over a URL the server signed. */
export async function uploadToSignedUrl(bucket: string, path: string, token: string, file: File) {
  const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, file, { contentType: file.type })
  if (error) throw new Error('The upload did not complete. Try again.')
}

/**
 * A document's bytes go straight to storage over a signed upload URL, so a big
 * file is never a base64 body in the function's memory. Three steps: get the
 * URL (the server checks permission), upload the file, register the row.
 * `idField` names the parent record on the wire.
 */
export async function uploadDocument(
  fn: FunctionName,
  bucket: string,
  idField: string,
  id: string,
  file: File,
  /** What the file is, and the file it is a new version of. */
  extra: DocumentUploadExtra = {},
) {
  // The type comes from the file's name: browsers report none for some kinds, and differ on others.
  const contentType = uploadKindOf(file.name)?.contentType ?? file.type
  const fileFacts = { fileName: file.name, contentType, sizeBytes: file.size }
  const { path, token } = await invokeUploadStep<{ path: string; token: string }>(fn, 'document_upload_url', {
    [idField]: id,
    ...fileFacts,
  })
  const { error } = await supabase.storage
    .from(bucket)
    .uploadToSignedUrl(path, token, file, { contentType })
  if (error) throw new Error('The upload did not complete. Try again.')
  return invokeUploadStep<{ message: string; id: string }>(fn, 'register_document', {
    [idField]: id,
    path,
    ...fileFacts,
    ...extra,
  })
}

export interface DocumentUploadExtra {
  metadata?: DocumentMetadata
  versionOf?: string
  /** The folder of its record a new file goes straight into. */
  folderId?: string | null
}
