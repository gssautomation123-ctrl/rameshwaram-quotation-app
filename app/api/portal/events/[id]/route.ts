import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { requireClient } from '@/app/lib/apiAuth'
import { isQuoteVisibleToClient } from '@/app/lib/eventStatus'
import { savedAnnexureRows } from '@/app/lib/annexure'

const SETTINGS_FIELDS = 'company_name, company_phone, company_address, bank_name, bank_account_name, bank_account_no, bank_ifsc, bank_branch, default_t_and_c'

// A client's own quotation, once staff have sent it
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const caller = await requireClient(req)
        if (caller.denied) return caller.denied

        const { id } = await params
        const db = getAdminClient()
        const { data: row } = await db.from('events').select('*, clients(*)')
            .eq('id', id).eq('client_id', caller.clientId).maybeSingle()
        if (!row) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
        if (!isQuoteVisibleToClient(row)) {
            return NextResponse.json({ error: 'Your quotation is not ready yet.' }, { status: 403 })
        }

        const [selections, stations, items, settings] = await Promise.all([
            db.from('menu_selections').select('*').eq('event_id', id).order('category_title', { ascending: true }),
            db.from('menu_stations').select('id, name'),
            db.from('menu_items').select('name, station_id'),
            db.from('app_settings').select(SETTINGS_FIELDS).maybeSingle(),
        ])
        for (const result of [selections, stations, items, settings]) {
            if (result.error) throw result.error
        }

        // The usual charge per extra hour, only for a quotation without rows of its own
        let extensionCharge: string | null = null
        if (!savedAnnexureRows(row.annexure_c)) {
            const { data, error } = await db.from('app_settings').select('extension_charge').maybeSingle()
            if (error && error.code !== '42703') throw error // 42703: the column has not been added yet
            extensionCharge = data?.extension_charge ?? null
            if (!extensionCharge) console.error('app_settings.extension_charge is not set up', error?.message || '')
        }

        const stationNames = new Map((stations.data || []).map(s => [s.id, s.name]))
        const itemStations = Object.fromEntries((items.data || []).map(i => [i.name, stationNames.get(i.station_id) || '']))
        const event = { ...row }
        delete event.internal_notes // for staff only
        return NextResponse.json({ event, selections: selections.data, itemStations, settings: { ...settings.data, ...(extensionCharge && { extension_charge: extensionCharge }) } })
    } catch (err) {
        console.error('Portal quotation load failed:', err)
        return NextResponse.json({ error: 'Could not load your quotation. Please try again.' }, { status: 500 })
    }
}
