import { NextResponse } from 'next/server'
import { getAdminClient } from '@/app/lib/supabaseAdmin'
import { isCronRequest, requireStaff } from '@/app/lib/apiAuth'
import { emailSender, escapeHtml, splitEmails } from '@/app/lib/email'
import { getComputedEventStatus, isQuoteLockedForStaff } from '@/app/lib/eventStatus'
import { addDays, getMenuLock, todayInIndia } from '@/app/lib/menuRules'
import { Resend } from 'resend'

// Vercel's daily schedule calls GET and sends CRON_SECRET automatically
export async function GET(req: Request) {
  return authorizeAndRun(req)
}

// The "run reminders" button on the Settings page calls POST with the admin's login
export async function POST(req: Request) {
  return authorizeAndRun(req)
}

async function authorizeAndRun(req: Request) {
  const isCron = isCronRequest(req)
  if (!isCron) {
    const denied = await requireStaff(req, { admin: true })
    if (denied) return denied
  }
  return handleReminders(isCron)
}

async function handleReminders(skipWhenEmpty: boolean) {
  try {
    const supabase = getAdminClient()
    const resendApiKey = process.env.RESEND_API_KEY
    const resend = resendApiKey ? new Resend(resendApiKey) : null

    // Fetch settings
    const { data: settings } = await supabase.from('app_settings').select('*').single()
    const adminEmail = settings?.admin_email || 'admin@therameshwaramcafe.org'
    const companyName = settings?.company_name || 'The Rameshwaram Cafe'
    const whatsappPhone = settings?.whatsapp_phone || ''
    const whatsappWebhookUrl = settings?.whatsapp_webhook_url || process.env.WHATSAPP_WEBHOOK_URL || ''
    const enableEmail = settings?.enable_email_reminders !== false
    const enableWhatsapp = settings?.enable_whatsapp_reminders !== false

    // Event dates are plain YYYY-MM-DD days, so compare them as text with today's date in India
    const today = todayInIndia()
    const nextWeek = addDays(today, 7)
    const warnDays = Math.max(0, settings?.reminder_days ?? 2)
    const warnUntil = addDays(today, warnDays)
    const day = (date: string) => new Date(date).toLocaleDateString('en-GB', { timeZone: 'UTC' })

    const { data: allEvents, error: eventsError } = await supabase
      .from('events')
      .select('*, client:clients(entity_name, contact_person, mobile)')
      .order('event_date', { ascending: true })

    if (eventsError) throw eventsError

    // Events that are over need no reminder
    const events = (allEvents || []).filter(e => (e.end_date || e.event_date) >= today)
    const active = events.filter(e => e.status !== 'cancelled')

    // >> A. Coming up in the next 7 days, or happening now
    const upcomingEvents = active.filter(e => e.event_date <= nextWeek)

    // >> B. Menus and change requests waiting for the cafe
    const newRequests = active.filter(e => ['client_submitted', 'edit_requested'].includes(getComputedEventStatus(e)) || e.status === 'pending_admin_approval')

    // >> C. Cancelled events whose date has not passed
    const rejectedEvents = events.filter(e => e.status === 'cancelled')

    // >> D. Close to the event and the client can still change the menu
    const menuLockingWarning = active.filter(e => e.event_date <= warnUntil && !getMenuLock(e, today))

    // >> E. Close to the event and the quotation is not sent
    const quotationLockingWarning = active.filter(e => e.event_date <= warnUntil && !isQuoteLockedForStaff(e))

    // The daily run stays quiet when there is nothing to say. The button always sends.
    if (skipWhenEmpty && ![upcomingEvents, newRequests, rejectedEvents, menuLockingWarning, quotationLockingWarning].some(list => list.length)) {
      return NextResponse.json({ success: true, skipped: true, message: 'Nothing to remind about today.' })
    }

    const summaryReport = {
      timestamp: new Date().toISOString(),
      upcomingEventsCount: upcomingEvents.length,
      newRequestsCount: newRequests.length,
      rejectedEventsCount: rejectedEvents.length,
      menuLockingWarningCount: menuLockingWarning.length,
      quotationLockingWarningCount: quotationLockingWarning.length,
      upcomingEvents,
      newRequests,
      rejectedEvents,
      menuLockingWarning,
      quotationLockingWarning,
    }

    // --- 1. PREPARE WHATSAPP MESSAGE ---
    const waLines: string[] = [
      `🔔 *${companyName.toUpperCase()}*`,
      `*DAILY REMINDER*`,
      `📅 *Date:* ${day(today)}`,
      `─────────────────────────`,
      `*A. COMING UP IN 7 DAYS*: ${upcomingEvents.length}`,
      upcomingEvents.length > 0
        ? upcomingEvents.map(e => `• *${e.event_code}* - ${e.client?.entity_name || 'Client'} (${day(e.event_date)})`).join('\n')
        : '• _No upcoming events in next 7 days._',
      ``,
      `*B. WAITING FOR THE CAFE*: ${newRequests.length}`,
      newRequests.length > 0
        ? newRequests.map(e => `• *${e.event_code}* - ${e.client?.entity_name || 'Client'} [Status: ${e.status}]`).join('\n')
        : '• _No pending requests requiring review._',
      ``,
      `*C. CANCELLED*: ${rejectedEvents.length}`,
      rejectedEvents.length > 0
        ? rejectedEvents.map(e => `• *${e.event_code}* - ${e.client?.entity_name || 'Client'}`).join('\n')
        : '• _No cancelled events._',
      ``,
      `*D. MENU STILL OPEN (${warnDays} days or less to go)*: ${menuLockingWarning.length}`,
      menuLockingWarning.length > 0
        ? menuLockingWarning.map(e => `• ⚠️ *${e.event_code}* - ${e.client?.entity_name || 'Client'} (Event: ${day(e.event_date)}) - *Lock the menu*`).join('\n')
        : '• _No menus still open._',
      ``,
      `*E. QUOTATION NOT SENT (${warnDays} days or less to go)*: ${quotationLockingWarning.length}`,
      quotationLockingWarning.length > 0
        ? quotationLockingWarning.map(e => `• ⚠️ *${e.event_code}* - ${e.client?.entity_name || 'Client'} (Event: ${day(e.event_date)}) - *Send the quotation*`).join('\n')
        : '• _All quotations are sent._',
      `─────────────────────────`,
      `⚙️ _Sent automatically every day._`
    ]

    const whatsappMessage = waLines.join('\n')
    const cleanPhone = whatsappPhone.replace(/[^0-9]/g, '')
    const whatsappUrl = cleanPhone 
      ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(whatsappMessage)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappMessage)}`

    // --- 2. DISPATCH WHATSAPP (Webhook if configured) ---
    let whatsappSent = false
    let whatsappError: string | null = null

    if (enableWhatsapp && whatsappWebhookUrl) {
      try {
        const waRes = await fetch(whatsappWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: cleanPhone || undefined,
            message: whatsappMessage,
            summary: summaryReport
          })
        })
        if (waRes.ok) {
          whatsappSent = true
        } else {
          whatsappError = `Webhook responded with status ${waRes.status}`
        }
      } catch (err: any) {
        whatsappError = err.message
      }
    }

    // --- 3. DISPATCH EMAIL VIA RESEND ---
    let emailSent = false
    let emailError: string | null = null

    if (enableEmail && resend) {
      const htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 650px; margin: 0 auto; color: #1e293b; background-color: #f8fafc; padding: 24px; border-radius: 16px;">
          <div style="background-color: #0f172a; padding: 20px; text-align: center; border-radius: 12px; margin-bottom: 24px;">
            <h2 style="color: #ffffff; margin: 0; font-size: 20px;">${escapeHtml(companyName)}</h2>
            <p style="color: #94a3b8; font-size: 12px; margin-top: 6px;">Daily reminder</p>
          </div>

          <!-- Section A: Upcoming Events -->
          <div style="background-color: #ffffff; padding: 16px; border-radius: 12px; margin-bottom: 16px; border: 1px solid #e2e8f0;">
            <h3 style="color: #2563eb; margin-top: 0; font-size: 14px; text-transform: uppercase;">A. Coming up in 7 days: ${upcomingEvents.length}</h3>
            ${upcomingEvents.map(e => `<p style="font-size: 13px; margin: 4px 0;">• <strong>${escapeHtml(e.event_code)}</strong> - ${escapeHtml(e.client?.entity_name || 'Client')} (${day(e.event_date)})</p>`).join('') || '<p style="font-size: 12px; color: #94a3b8;">No upcoming events in next 7 days.</p>'}
          </div>

          <!-- Section B: New Requests -->
          <div style="background-color: #ffffff; padding: 16px; border-radius: 12px; margin-bottom: 16px; border: 1px solid #e2e8f0;">
            <h3 style="color: #d97706; margin-top: 0; font-size: 14px; text-transform: uppercase;">B. Waiting for the cafe: ${newRequests.length}</h3>
            ${newRequests.map(e => `<p style="font-size: 13px; margin: 4px 0;">• <strong>${escapeHtml(e.event_code)}</strong> - ${escapeHtml(e.client?.entity_name || 'Client')} (Status: ${e.status})</p>`).join('') || '<p style="font-size: 12px; color: #94a3b8;">No pending requests requiring review.</p>'}
          </div>

          <!-- Section C: Rejected Events -->
          <div style="background-color: #ffffff; padding: 16px; border-radius: 12px; margin-bottom: 16px; border: 1px solid #e2e8f0;">
            <h3 style="color: #dc2626; margin-top: 0; font-size: 14px; text-transform: uppercase;">C. Cancelled: ${rejectedEvents.length}</h3>
            ${rejectedEvents.map(e => `<p style="font-size: 13px; margin: 4px 0;">• <strong>${escapeHtml(e.event_code)}</strong> - ${escapeHtml(e.client?.entity_name || 'Client')}</p>`).join('') || '<p style="font-size: 12px; color: #94a3b8;">No cancelled events.</p>'}
          </div>

          <!-- Section D: Menu Locking Warning -->
          <div style="background-color: #ffffff; padding: 16px; border-radius: 12px; margin-bottom: 16px; border: 1px solid #e2e8f0;">
            <h3 style="color: #7c3aed; margin-top: 0; font-size: 14px; text-transform: uppercase;">D. Menu still open (${warnDays} days or less to go): ${menuLockingWarning.length}</h3>
            ${menuLockingWarning.map(e => `<p style="font-size: 13px; margin: 4px 0; color: #b45309;">• ⚠️ <strong>${escapeHtml(e.event_code)}</strong> - ${escapeHtml(e.client?.entity_name || 'Client')} (Event Date: ${day(e.event_date)})</p>`).join('') || '<p style="font-size: 12px; color: #94a3b8;">No menus still open.</p>'}
          </div>

          <!-- Section E: Quotation Locking Warning -->
          <div style="background-color: #ffffff; padding: 16px; border-radius: 12px; margin-bottom: 16px; border: 1px solid #e2e8f0;">
            <h3 style="color: #0284c7; margin-top: 0; font-size: 14px; text-transform: uppercase;">E. Quotation not sent (${warnDays} days or less to go): ${quotationLockingWarning.length}</h3>
            ${quotationLockingWarning.map(e => `<p style="font-size: 13px; margin: 4px 0; color: #b45309;">• ⚠️ <strong>${escapeHtml(e.event_code)}</strong> - ${escapeHtml(e.client?.entity_name || 'Client')} (Event Date: ${day(e.event_date)})</p>`).join('') || '<p style="font-size: 12px; color: #94a3b8;">All quotations are sent.</p>'}
          </div>

          <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 24px;">Sent automatically every day by the ${escapeHtml(companyName)} quotation system</p>
        </div>
      `

      try {
        const { error: sendErr } = await resend.emails.send({
          from: emailSender(`${companyName} Reminders`),
          to: splitEmails(adminEmail),
          subject: `Daily reminder - ${day(today)}`,
          html: htmlContent,
        })
        if (!sendErr) emailSent = true
        else emailError = sendErr.message
      } catch (e: any) {
        emailError = e.message
      }
    }

    return NextResponse.json({
      success: true,
      emailSent,
      emailError,
      whatsappSent,
      whatsappError,
      whatsappMessage,
      whatsappUrl,
      // Counts only: full event and client records must not leave the server here
      summaryReport: {
        timestamp: summaryReport.timestamp,
        upcomingEventsCount: summaryReport.upcomingEventsCount,
        newRequestsCount: summaryReport.newRequestsCount,
        rejectedEventsCount: summaryReport.rejectedEventsCount,
        menuLockingWarningCount: summaryReport.menuLockingWarningCount,
        quotationLockingWarningCount: summaryReport.quotationLockingWarningCount,
      },
    })

  } catch (error: any) {
    console.error("Cron Error: ", error)
    return NextResponse.json({ success: false, error: error.message }, { status: 500 })
  }
}
