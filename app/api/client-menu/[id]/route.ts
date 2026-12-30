import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { getEventDays, getMenuLock, isBananaLeaf } from '@/app/lib/menuRules'
import { findPlatePrice, loadPlatePrices, PRICES_NOT_SET_UP } from '@/app/lib/platePrices'
import { createConfirmationToken } from '@/app/lib/confirmationToken'

// Clients open their menu from a shared link without logging in. The long random
// event id in the link is what gives access, so only send what that page needs:
// no prices, notes, phone numbers or email addresses.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EVENT_FIELDS = 'id, event_code, event_date, end_date, city, state, venue_name, venue_address, venue_zipcode, status, quote_status, menu_locked, clients(entity_name, contact_person, address, city, state)'

type Context = { params: Promise<{ id: string }> }

function fail(error: string, status: number) {
    return NextResponse.json({ error }, { status })
}

async function loadEvent(id: string) {
    if (!UUID.test(id)) return null
    const { data, error } = await getAdminClient().from('events').select(EVENT_FIELDS).eq('id', id).maybeSingle()
    if (error) throw error
    return data
}

export async function GET(_req: Request, { params }: Context) {
    try {
        const { id } = await params
        const event = await loadEvent(id)
        if (!event) return fail('Event not found', 404)

        const db = getAdminClient()
        const [categories, stations, items, presets, selections] = await Promise.all([
            db.from('menu_categories').select('id, title, sort_order').order('sort_order'),
            db.from('menu_stations').select('id, category_id, name, selection_type, sort_order').order('sort_order'),
            db.from('menu_items').select('id, station_id, name').order('name'),
            db.from('menu_presets').select('*').order('sort_order').order('created_at'),
            db.from('menu_selections').select('category_id, category_title, pax, selected_items').eq('event_id', id),
        ])
        for (const result of [categories, stations, items, presets, selections]) {
            if (result.error) throw result.error
        }

        return NextResponse.json({
            event,
            lock: getMenuLock(event),
            days: getEventDays(event),
            categories: categories.data,
            stations: stations.data,
            items: items.data,
            presets: presets.data,
            selections: selections.data,
        })
    } catch (err) {
        console.error('Client menu load failed:', err)
        return fail('Could not load the menu. Please try again.', 500)
    }
}

export async function POST(req: Request, { params }: Context) {
    try {
        const { id } = await params
        const body = await req.json().catch(() => null)
        const sessions = body?.sessions
        if (!Array.isArray(sessions) || sessions.length === 0 || sessions.length > 300) {
            return fail('Please choose at least one session and guest count.', 400)
        }

        const event = await loadEvent(id)
        if (!event) return fail('Event not found', 404)
        if (getMenuLock(event)) return fail('This menu is locked. Please contact our team to make changes.', 409)

        const db = getAdminClient()
        const { data: categories, error: categoryError } = await db.from('menu_categories').select('id, title')
        if (categoryError) throw categoryError

        const platePrices = await loadPlatePrices(db)
        if (!platePrices) return fail(PRICES_NOT_SET_UP, 503)

        const days = getEventDays(event)
        const seen = new Set<string>()
        const selections = []
        let dishCount = 0
        for (const session of sessions) {
            const { dayIndex, categoryId, pax, items } = session || {}
            const category = categories.find(c => c.id === categoryId)
            const key = `${dayIndex}_${categoryId}`
            const valid = category && Number.isInteger(dayIndex) && dayIndex >= 0 && dayIndex < days.length
                && Number.isInteger(pax) && pax > 0 && pax <= 1000000 && !seen.has(key)
                && Array.isArray(items) && items.length <= 500
                && items.every((i: unknown) => typeof i === 'string' && i.trim() !== '' && i.length <= 300)
            if (!valid) return fail('Some menu details are not valid. Please check the guest counts and try again.', 400)

            const price = findPlatePrice(platePrices, category.title, pax, days.length)
            if (price === null) {
                console.error(`No row in app_settings.plate_prices fits ${category.title}, ${pax} guests, ${days.length} days`)
                return fail(PRICES_NOT_SET_UP, 503)
            }

            seen.add(key)
            dishCount += isBananaLeaf(category.title) ? 1 : items.length // a banana leaf meal is a fixed set
            selections.push({
                category_id: category.id,
                category_title: `Day ${dayIndex + 1} (${days[dayIndex]}) - ${category.title}`,
                pax,
                price_per_plate: price,
                selected_items: JSON.stringify(items), // the quotation page expects a JSON string
            })
        }
        if (dishCount === 0) return fail('Please choose at least one dish before confirming.', 400)

        const { error: saveError } = await db.rpc('submit_client_menu', { p_event_id: id, p_selections: selections })
        if (saveError) throw saveError

        // The quotation sent earlier no longer matches this menu, so staff can work on it again
        const { error: reopenError } = await db.from('events').update({ quote_submitted: null }).eq('id', id)
        if (reopenError) console.error('Menu saved, but the quotation is still locked for staff:', reopenError)

        const client = event.clients as unknown as { entity_name?: string; contact_person?: string } | null
        const clientName = client?.entity_name || client?.contact_person || 'Client'
        const { error: logError } = await db.from('activity_logs').insert({
            actor_name: clientName,
            client_name: clientName,
            action: 'Changed Menu',
            district_state: [event.city, event.state].filter(Boolean).join(', ') || 'Karnataka',
            event_start_date: event.event_date,
            event_code: event.event_code || 'EVENT',
        })
        if (logError) console.error('Menu saved, but the activity log entry failed:', logError)

        return NextResponse.json({ success: true, confirmationToken: createConfirmationToken(id) })
    } catch (err) {
        console.error('Client menu save failed:', err)
        return fail('Your menu could not be saved. Please try again.', 500)
    }
}
