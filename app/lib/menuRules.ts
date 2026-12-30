// Rules for the client menu page. Used by the server, which has the final say.

const DAY_MS = 24 * 60 * 60 * 1000

/** Today's date in India as YYYY-MM-DD, wherever the server runs. */
export function todayInIndia(now: Date = new Date()): string {
    return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

export function addDays(date: string, days: number): string {
    return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10)
}

export type MenuLock = 'closed' | 'cancelled' | 'admin' | 'date' | 'edit_requested' | 'submitted' | null

type LockFields = {
    event_date: string
    end_date?: string | null
    status?: string | null
    quote_status?: string | null
    menu_locked?: boolean | null
}

/** Clients cannot change the menu from 2 days before the event. */
export function isMenuCutoffReached(eventDate: string, today: string = todayInIndia()): boolean {
    return today >= addDays(eventDate, -2)
}

/** Why the client cannot edit the menu, or null when they can. */
export function getMenuLock(event: LockFields, today: string = todayInIndia()): MenuLock {
    if (event.status === 'cancelled') return 'cancelled'
    if (today > (event.end_date || event.event_date)) return 'closed'
    if (event.menu_locked === true) return 'admin'
    if (event.menu_locked === false) return null // staff unlocked it on purpose
    if (isMenuCutoffReached(event.event_date, today)) return 'date'
    if (event.status === 'edit_requested' || event.quote_status === 'edit_requested') return 'edit_requested'
    if (['client_submitted', 'submitted', 'sent'].includes(event.quote_status || '')) return 'submitted'
    if (['pending_admin_approval', 'sent', 'confirmed'].includes(event.status || '')) return 'submitted'
    return null
}

/** What staff see next to the switch when the client cannot change the menu. */
export const MENU_LOCK_TEXT: Record<Exclude<MenuLock, null>, string> = {
    closed: 'Off. The event is over.',
    cancelled: 'Off. The event is cancelled.',
    admin: 'Off. You locked their menu.',
    date: 'Off. The event is 2 days away or less. Turn on to allow one more change.',
    edit_requested: 'Off. They asked to change it. Turn on to allow it.',
    submitted: 'Off. Their menu is in or the quotation was sent. Turn on to allow one more change.',
}

/** One label per event day, e.g. "21 Aug". */
export function getEventDays(event: { event_date: string; end_date?: string | null }): string[] {
    const days: string[] = []
    const end = Date.parse(event.end_date || event.event_date)
    for (let d = Date.parse(event.event_date); d <= end && days.length < 60; d += DAY_MS) {
        days.push(new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }))
    }
    return days
}

/** A real calendar day written as YYYY-MM-DD (so not 31 February). */
export function isRealDate(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const time = Date.parse(value)
    return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

/** Banana leaf meals. The cafe serves a fixed set, so the client may leave the dishes empty. */
export function isBananaLeaf(mealTitle?: string | null): boolean {
    return (mealTitle || '').trim().toUpperCase().startsWith('BANANA LEAF')
}

const DAY_LABEL = /^Day (\d+) \([^)]*\)/

/** "Day 2 (5 Jan) - LUNCH" with the date of day 2 of the event as it is now. */
export function withEventDay(title: string, days: string[]): string {
    const label = days[Number(title.match(DAY_LABEL)?.[1]) - 1]
    return label ? title.replace(DAY_LABEL, (_, n) => `Day ${n} (${label})`) : title
}
