// Server-only. After a client saves a menu, the server hands the page a pass that
// allows one kind of email (the menu confirmation) for that event for 10 minutes.
import { createHmac, timingSafeEqual } from 'crypto'

const LIFETIME_MS = 10 * 60 * 1000

function sign(eventId: string, expires: number): string {
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!key) throw new Error('SUPABASE_SECRET_KEY is not configured')
    return createHmac('sha256', key).update(`menu-confirmation:${eventId}:${expires}`).digest('hex')
}

export function createConfirmationToken(eventId: string): string {
    const expires = Date.now() + LIFETIME_MS
    return `${expires}.${sign(eventId, expires)}`
}

export function isValidConfirmationToken(eventId: string, token: unknown): boolean {
    if (typeof token !== 'string') return false
    const [expiresText, signature = ''] = token.split('.')
    const expires = Number(expiresText)
    if (!Number.isSafeInteger(expires) || expires < Date.now()) return false
    const expected = Buffer.from(sign(eventId, expires))
    const given = Buffer.from(signature)
    return expected.length === given.length && timingSafeEqual(expected, given)
}
