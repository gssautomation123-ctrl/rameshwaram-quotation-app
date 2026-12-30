import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { requireClient } from '@/app/lib/apiAuth'
import { addDays, isRealDate, todayInIndia } from '@/app/lib/menuRules'

// internal_notes is for staff only, so it is deliberately not in this list
const PORTAL_FIELDS = 'id, created_at, event_code, event_date, end_date, pax_count, event_type, city, state, venue_name, venue_address, venue_zipcode, google_maps_link, poc_name, poc_mobile, poc_email, status, quote_status, quote_submitted, menu_locked'
const TEXT_FIELDS = ['event_type', 'city', 'state', 'venue_name', 'venue_address', 'venue_zipcode', 'google_maps_link', 'poc_name', 'poc_mobile', 'poc_email'] as const

export async function GET(req: Request) {
    try {
        const caller = await requireClient(req)
        if (caller.denied) return caller.denied

        const { data, error } = await getAdminClient().from('events').select(`${PORTAL_FIELDS}, menu_selections(pax)`)
            .eq('client_id', caller.clientId).order('created_at', { ascending: false })
        if (error) throw error
        return NextResponse.json({ events: data })
    } catch (err) {
        console.error('Portal events load failed:', err)
        return NextResponse.json({ error: 'Could not load your requests. Please try again.' }, { status: 500 })
    }
}

export async function POST(req: Request) {
    try {
        const caller = await requireClient(req)
        if (caller.denied) return caller.denied

        const body = await req.json().catch(() => null)
        const endDate = body?.end_date || body?.event_date
        const code = typeof body?.event_code === 'string' ? body.event_code.replace(/[^A-Za-z0-9]/g, '').slice(0, 40) : ''
        const today = todayInIndia()
        if (!code || !isRealDate(body?.event_date) || !isRealDate(endDate) || endDate < body.event_date) {
            return NextResponse.json({ error: 'Please check the event dates and try again.' }, { status: 400 })
        }
        if (body.event_date < today) return NextResponse.json({ error: 'The first day has already passed. Please choose a later date.' }, { status: 400 })
        if (body.event_date > addDays(today, 5 * 366) || endDate > addDays(body.event_date, 59)) {
            return NextResponse.json({ error: 'Please check the dates. An event can be up to 60 days long and up to 5 years from now.' }, { status: 400 })
        }

        const event: Record<string, unknown> = {
            client_id: caller.clientId,
            event_date: body.event_date,
            end_date: endDate,
            pax_count: Math.min(Math.max(parseInt(body.pax_count) || 0, 0), 1000000),
            status: 'draft',
            quote_status: 'draft',
        }
        for (const field of TEXT_FIELDS) {
            const value = body[field]
            event[field] = typeof value === 'string' ? value.replace(/\0/g, '').slice(0, 2000) : null
        }
        // Staff click this link, so only a normal web address is kept
        if (event.google_maps_link && !/^https?:\/\//i.test(event.google_maps_link as string)) event.google_maps_link = null

        // Event codes must be unique: a second event for the same client and date gets "-2", "-3"...
        for (let attempt = 1; attempt <= 20; attempt++) {
            const { data, error } = await getAdminClient().from('events')
                .insert({ ...event, event_code: attempt === 1 ? code : `${code}-${attempt}` })
                .select('id, event_code').single()
            if (!error) return NextResponse.json({ event: data })
            if (error.code !== '23505') throw error
        }
        return NextResponse.json({ error: 'You already have many requests for this date. Please contact our team.' }, { status: 409 })
    } catch (err) {
        console.error('Portal request failed:', err)
        return NextResponse.json({ error: 'Your request could not be saved. Please try again.' }, { status: 500 })
    }
}
