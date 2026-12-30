import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { requireClient } from '@/app/lib/apiAuth'
import { getMenuLock } from '@/app/lib/menuRules'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const caller = await requireClient(req)
        if (caller.denied) return caller.denied

        const { id } = await params
        const db = getAdminClient()
        const { data: event } = await db.from('events')
            .select('event_date, end_date, status, quote_status, menu_locked')
            .eq('id', id).eq('client_id', caller.clientId).maybeSingle()
        if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
        if (['closed', 'cancelled'].includes(getMenuLock(event) || '')) {
            return NextResponse.json({ error: 'This event is closed, so it can no longer be changed.' }, { status: 409 })
        }

        const { error } = await db.from('events')
            .update({ quote_status: 'edit_requested', status: 'edit_requested' })
            .eq('id', id).eq('client_id', caller.clientId)
        if (error) throw error
        return NextResponse.json({ success: true })
    } catch (err) {
        console.error('Portal edit request failed:', err)
        return NextResponse.json({ error: 'Your edit request could not be sent. Please try again.' }, { status: 500 })
    }
}
