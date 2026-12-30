import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { requireStaff } from '@/app/lib/apiAuth'
import { emailDate, emailSender, escapeHtml, readPdf, splitEmails } from '@/app/lib/email'
import { isQuoteVisibleToClient } from '@/app/lib/eventStatus'
import { Resend } from 'resend'

/** Emails a quotation that staff already marked as sent, with the PDF attached. */
export async function POST(req: Request) {
    try {
        const denied = await requireStaff(req, { permission: 'quotations' })
        if (denied) return denied

        const { eventId, pdfBase64 } = await req.json()
        if (typeof eventId !== 'string' || !eventId) return NextResponse.json({ error: 'Missing event ID' }, { status: 400 })
        const pdf = readPdf(pdfBase64)
        if (!pdf) return NextResponse.json({ error: 'The quotation PDF is missing or larger than 4 MB.' }, { status: 400 })

        if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: 'Email is not set up yet.' }, { status: 503 })

        const supabase = getAdminClient()
        const { data: event, error: eventError } = await supabase
            .from('events')
            .select('id, event_code, event_date, status, quote_submitted, client:clients(entity_name, contact_person, email, auth_user_id)')
            .eq('id', eventId)
            .maybeSingle()
        if (eventError || !event) return NextResponse.json({ error: 'Event not found.' }, { status: 404 })
        if (!isQuoteVisibleToClient(event)) return NextResponse.json({ error: 'This quotation is not marked as sent.' }, { status: 409 })

        const client = (Array.isArray(event.client) ? event.client[0] : event.client) as
            { entity_name?: string; contact_person?: string; email?: string; auth_user_id?: string | null } | null
        const to = splitEmails(client?.email)
        if (to.length === 0) return NextResponse.json({ error: 'This client has no email address.' }, { status: 400 })

        const { data: settings } = await supabase.from('app_settings').select('company_name').maybeSingle()
        const company = settings?.company_name || 'The Rameshwaram Cafe'
        const portalLink = `${process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'}/portal/dashboard`

        const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
            from: emailSender(company),
            to,
            subject: `Your quotation from ${company} - ${event.event_code}`,
            html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1f2d26; line-height: 1.5;">
        <h2 style="color: #1c5b3f;">Your quotation is ready</h2>
        <p>Dear ${escapeHtml(client?.contact_person || client?.entity_name || 'Guest')},</p>
        <p>Thank you for choosing <strong>${escapeHtml(company)}</strong> for your event on <strong>${emailDate(event.event_date)}</strong>. Your quotation is attached to this email as a PDF.</p>
        ${client?.auth_user_id ? `<p style="margin: 28px 0;"><a href="${portalLink}" style="background-color: #1c5b3f; color: #ffffff; padding: 12px 22px; text-decoration: none; border-radius: 8px; font-weight: bold;">See it in your account</a></p>` : ''}
        <p>If you would like to change anything, please contact us.</p>
        <p>Best regards,<br/><strong>${escapeHtml(company)}</strong></p>
      </div>`,
            attachments: [{ filename: `Quotation_${event.event_code}.pdf`, content: pdf }],
        })
        if (error) {
            console.error('Quotation email failed:', error)
            return NextResponse.json({ error: error.message }, { status: 502 })
        }

        return NextResponse.json({ success: true, sentTo: to })
    } catch (err) {
        console.error('Quotation email failed:', err)
        return NextResponse.json({ error: 'The email could not be sent.' }, { status: 500 })
    }
}
