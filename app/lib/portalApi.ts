import { supabase } from './supabase'

/**
 * Clients read and change their events through the server, which only ever
 * hands them their own. Throws a readable error when the server says no.
 */
export async function portalRequest<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  const res = await fetch(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${session?.access_token || ''}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const result = await res.json().catch(() => null)
  if (!res.ok || !result) {
    throw new Error(result?.error || 'The server did not answer properly. Please try again.')
  }
  return result as T
}
