// Server-only helpers that decide who may call an API route.
// Import this from app/api/** only, never from a page or component.
import { createHash, timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function getBearerToken(req: Request): string {
    const header = req.headers.get('authorization') || ''
    return header.startsWith('Bearer ') ? header.slice(7).trim() : ''
}

/** True only when CRON_SECRET is configured and the caller sent it. */
export function isCronRequest(req: Request): boolean {
    const secret = process.env.CRON_SECRET
    const token = getBearerToken(req)
    if (!secret || !token) return false

    const digest = (value: string) => createHash('sha256').update(value).digest()
    return timingSafeEqual(digest(token), digest(secret))
}

/** Finds out who is calling from their login token. */
async function getCaller(req: Request) {
    const token = getBearerToken(req)
    if (!token) return { denied: NextResponse.json({ error: 'Please log in first.' }, { status: 401 }) }

    // Acts as the caller, so database rules apply to them (same read as AppSidebar)
    const db = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
        {
            auth: { autoRefreshToken: false, persistSession: false },
            global: { headers: { Authorization: `Bearer ${token}` } }
        }
    )
    const { data: { user }, error } = await db.auth.getUser(token)
    if (error || !user) {
        return { denied: NextResponse.json({ error: 'Your session has expired. Please log in again.' }, { status: 401 }) }
    }
    return { db, user }
}

/**
 * Checks that the caller is a signed-in staff member (has a `profiles` row).
 * With `admin: true` they also need the `settings` permission, and with
 * `permission` that tick from Settings > People.
 * Returns null when allowed, or the error response to send back.
 */
export async function requireStaff(req: Request, { admin = false, permission = '' } = {}): Promise<NextResponse | null> {
    const caller = await getCaller(req)
    if (caller.denied) return caller.denied

    const { data: profile } = await caller.db.from('profiles').select('permissions').eq('id', caller.user.id).maybeSingle()
    if (!profile) return NextResponse.json({ error: 'Staff access required.' }, { status: 403 })
    if (admin && !profile.permissions?.settings) {
        return NextResponse.json({ error: 'Admin access required.' }, { status: 403 })
    }
    if (permission && profile.permissions?.[permission] !== true) {
        return NextResponse.json({ error: 'Your login is not allowed to do this. Ask an admin to change it in Settings.' }, { status: 403 })
    }
    return null
}

/** Checks that the caller is signed in to the client portal and returns their client id. */
export async function requireClient(req: Request): Promise<{ denied: NextResponse } | { denied?: undefined; clientId: string }> {
    const caller = await getCaller(req)
    if (caller.denied) return { denied: caller.denied }

    const { data: client } = await caller.db.from('clients').select('id').eq('auth_user_id', caller.user.id).maybeSingle()
    if (!client) return { denied: NextResponse.json({ error: 'Client account required.' }, { status: 403 }) }
    return { clientId: client.id }
}
