import { logActivity, LogEntry } from './audit'

interface WriteResult {
  data: unknown
  error: { message: string } | null
}

/**
 * Supabase does not throw when a save fails, and a save blocked by the access
 * rules comes back with no error and no rows. Pass a write that ends in
 * .select('id'); this throws a readable error in both cases.
 */
export async function mustSave(write: PromiseLike<WriteResult>): Promise<void> {
  const { data, error } = await write
  if (error) throw new Error(error.message)
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Nothing was changed. The record may have been removed, or your login may not be allowed to change it.')
  }
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Record an action in the activity log. The action itself is already saved by
 * then, so a log problem must not look like the action failed.
 */
export async function recordActivity(entry: LogEntry): Promise<void> {
  try {
    await logActivity(entry)
  } catch (e) {
    console.warn('Activity log entry was not saved:', e)
  }
}

/**
 * Runs saves one after another, so that fast typing cannot store an older
 * value on top of a newer one.
 */
export function createSaveQueue() {
  let last: Promise<unknown> = Promise.resolve()
  return (save: () => Promise<void>): Promise<void> => {
    const next = last.then(save)
    last = next.catch(() => undefined)
    return next
  }
}
