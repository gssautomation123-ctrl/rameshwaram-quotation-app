// Server-only database client that bypasses row level security.
// Import this from app/api/** only, and check who is calling before using it.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

export function getAdminClient(): SupabaseClient {
    if (typeof window !== 'undefined') throw new Error('supabaseAdmin is server-only')
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!key) throw new Error('SUPABASE_SECRET_KEY is not configured')
    client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
        auth: { autoRefreshToken: false, persistSession: false }
    })
    return client
}
