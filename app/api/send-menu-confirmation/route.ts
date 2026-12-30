import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { isValidConfirmationToken } from '@/app/lib/confirmationToken'
import { emailDate, emailSender, escapeHtml, readPdf, splitEmails } from '@/app/lib/email'
import { Resend } from 'resend'

// Clients open their menu from a shared link without logging in, so this route
// cannot ask for a login. Instead it needs the short-lived pass that the server
// gives out when a menu is saved. It only sends to the email address on file, only
// a PDF, and only a few times per event.
const MAX_SENDS = 3
const WINDOW_MS = 10 * 60 * 1000

// Kept in memory per server instance, so this slows repeat sending but is not a hard limit
const recentSends = new Map<string, number[]>()

function isRateLimited(eventId: string): boolean {
    const now = Date.now()
    for (const [id, times] of recentSends) {
        const fresh = times.filter(t => now - t < WINDOW_MS)
        if (fresh.length) recentSends.set(id, fresh)
        else recentSends.delete(id)
    }
    const times = recentSends.get(eventId) || []
    if (times.length >= MAX_SENDS) return true
    recentSends.set(eventId, [...times, now])
    return false
}

export async function POST(req: Request) {
    try {
        const { eventId, pdfBase64, confirmationToken } = await req.json()
        if (!eventId) return NextResponse.json({ error: "Missing event ID" }, { status: 400 })
        if (!pdfBase64) return NextResponse.json({ error: "Missing PDF content" }, { status: 400 })
        if (typeof eventId !== 'string' || typeof pdfBase64 !== 'string') {
            return NextResponse.json({ error: "Invalid request" }, { status: 400 })
        }
        if (!isValidConfirmationToken(eventId, confirmationToken)) {
            return NextResponse.json({ error: "Please submit the menu again to receive a confirmation email" }, { status: 403 })
        }

        const pdf = readPdf(pdfBase64)
        if (!pdf) {
            return NextResponse.json({ error: "Attachment must be a PDF under 4 MB" }, { status: 400 })
        }

        const resendApiKey = process.env.RESEND_API_KEY
        if (!resendApiKey) return NextResponse.json({ error: "Resend API Key not configured." }, { status: 500 })

        const resend = new Resend(resendApiKey)
        const supabase = getAdminClient()

        // Fetch Event and Client Details
        const { data: event, error: evtErr } = await supabase
            .from('events')
            .select('*, client:clients(entity_name, contact_person, email)')
            .eq('id', eventId)
            .single()

        if (evtErr || !event) return NextResponse.json({ error: "Event not found" }, { status: 404 })

        const clientEmails = splitEmails(event.client?.email)
        if (clientEmails.length === 0) return NextResponse.json({ error: "Client does not have an email address on file." }, { status: 400 })

        // Fetch App Settings (for Company Name fallback)
        const { data: settings } = await supabase.from('app_settings').select('*').single()
        const companyName = settings?.company_name || 'The Rameshwaram Cafe'
        // The cafe gets a copy at the reminder address from Settings
        const cafeEmails = splitEmails(settings?.admin_email)

        // Construct Email
        const previewLink = `${process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'}/client-menu/${event.id}?preview=true`
        const clientName = event.client?.contact_person || event.client?.entity_name || 'Valued Client'

        const htmlContent = `
      <div style="font-family: sans-serif; max-w: 600px; margin: 0 auto; color: #333;">
        <h2 style="color: #2563eb;">Menu Selection Confirmed</h2>
        <p>Dear ${escapeHtml(clientName)},</p>
        <p>Thank you for submitting your menu selections for your upcoming event on <strong>${emailDate(event.event_date)}</strong>.</p>
        <p>We have received your selections and attached the confirmed menu document to this email for your reference.</p>
        
        <div style="text-align: center; margin: 30px 0;">
          <a href="${previewLink}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            View Your Selected Menu
          </a>
        </div>

        <p>Our team will review your selections and get in touch with you shortly. If you need to make any further changes, please contact us.</p>
        <br/>
        <p>Best Regards,</p>
        <p><strong>${escapeHtml(companyName)}</strong></p>
      </div>
    `

        if (isRateLimited(event.id)) {
            return NextResponse.json({ error: "Too many confirmation emails for this event. Please try again later." }, { status: 429 })
        }

        // Send email with PDF attachment
        const { data, error } = await resend.emails.send({
            from: emailSender(companyName),
            to: clientEmails,
            ...(cafeEmails.length > 0 && { cc: cafeEmails }),
            subject: `Menu Selection Confirmed - ${event.event_code}`,
            html: htmlContent,
            attachments: [
                {
                    filename: `Confirmed_Menu_${event.event_code}.pdf`,
                    content: pdf
                }
            ]
        })

        if (error) {
            console.error("Resend Error:", error)
            return NextResponse.json({ error: error.message }, { status: 500 })
        }

        return NextResponse.json({ success: true, message: "Menu confirmation email sent successfully!" })

    } catch (err: any) {
        console.error("Critical API Error:", err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
