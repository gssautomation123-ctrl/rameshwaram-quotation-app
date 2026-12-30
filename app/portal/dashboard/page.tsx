'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { LogOut, Plus } from 'lucide-react'
import { btn, getProgress, Flower, dateRange, daysAway, toast, Empty } from '@/app/components/ui'
import { guestCount, isQuoteVisibleToClient } from '@/app/lib/eventStatus'
import { getMenuLock } from '@/app/lib/menuRules'
import { portalRequest } from '@/app/lib/portalApi'
import { errorText } from '@/app/lib/saveCheck'

export default function PortalDashboard() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [clientProfile, setClientProfile] = useState<any>(null)
  const [events, setEvents] = useState<any[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    async function loadDashboard() {
      const { data: { session } } = await supabase.auth.getSession()
      
      if (!session) {
        router.push('/portal/login')
        return
      }

      // Fetch client profile based on auth user
      const { data: clientData, error: clientError } = await supabase
        .from('clients')
        .select('*')
        .eq('auth_user_id', session.user.id)
        .single()

      if (clientError || !clientData) {
        console.error("Could not load client profile", clientError)
        setLoadError('Your client profile could not be loaded. Please log out and log in again.')
        setLoading(false)
        return
      }

      setClientProfile(clientData)

      // Fetch events/requests for this client
      try {
        const { events: eventData } = await portalRequest<{ events: any[] }>('/api/portal/events')
        setEvents(eventData)
      } catch (e) {
        setLoadError(errorText(e))
      }
      setLoading(false)
    }

    loadDashboard()
  }, [router])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    router.push('/portal/login')
  }

  const handleRequestEdit = async (eventId: string) => {
    try {
      await portalRequest(`/api/portal/events/${eventId}/request-edit`, 'POST')
      setEvents(events.map(e => e.id === eventId ? { ...e, quote_status: 'edit_requested', status: 'edit_requested' } : e))
      toast('We have asked the cafe. They will reply soon.')
    } catch (e) {
      alert('Your request was not sent: ' + errorText(e))
    }
  }

  if (loading) return <div className="min-h-dvh flex items-center justify-center text-gray-500">Loading your events…</div>

  // One plain sentence on where the event stands, plus why the menu cannot be changed
  const message = (event: any) => {
    const lock = getMenuLock(event)
    const text = isQuoteVisibleToClient(event) && getProgress(event).done < 3 ? 'Your quotation is ready.' : lock === null && getProgress(event).done > 0 ? 'You can change your menu now.' : getProgress(event).clientText
    if (lock === 'date') return `${text} The menu can’t be changed within 2 days of the event.`
    if (lock === 'admin') return `${text} The cafe has locked the menu.`
    return text
  }

  return (
    <div className="min-h-dvh pb-16">
      <header className="bg-night text-white">
        <div className="max-w-5xl mx-auto px-4 py-3.5 flex items-center gap-3.5">
          <img src="/logo-mark.png" alt="The Rameshwaram Cafe" className="h-13" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] font-semibold leading-tight truncate">{clientProfile?.entity_name || 'The Rameshwaram Cafe'}</h1>
            <p className="text-sm text-[#bfd6ca] truncate">{clientProfile?.contact_person}</p>
          </div>
          <button onClick={handleLogout} className="flex items-center gap-2 h-10 px-3 -mr-3 rounded-lg text-[#cfe0d6] hover:bg-white/10"><LogOut size={18} /> Log out</button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6">
        <div className="flex items-center justify-between gap-3 mb-5">
          <h2 className="text-[27px] font-bold tracking-tight">Your events</h2>
          <Link href="/portal/new-request" className={`${btn.primary} h-11`}><Plus size={18} /> New event</Link>
        </div>

        {loadError ? (
          <div className="rounded-[14px] bg-white p-6 font-medium text-red-700">Your events could not be loaded. {loadError}</div>
        ) : events.length === 0 ? (
          <div className="rounded-[14px] bg-white"><Empty title="No events yet">Press New event and tell us the date, place and number of guests.</Empty></div>
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            {events.map(event => {
              const lock = getMenuLock(event)
              const p = getProgress(event)
              const quote = isQuoteVisibleToClient(event)
              const today = daysAway(event.event_date, event.end_date) === 'Today'
              return (
                <section key={event.id} className="rounded-[14px] bg-white p-5 flex flex-col">
                  <div className="flex items-center gap-3.5">
                    <Flower done={p.done} waiting={p.waiting} size={46} />
                    <div className="min-w-0">
                      <h3 className="text-[19px] font-semibold leading-tight">{today && 'Today, '}{dateRange(event.event_date, event.end_date, 'long')} {new Date(event.event_date).getFullYear() !== new Date().getFullYear() && new Date(event.event_date).getFullYear()}</h3>
                      <p className="text-gray-500 mt-0.5">{[event.venue_name || event.city, guestCount(event) ? `${guestCount(event)} guests` : ''].filter(Boolean).join(', ')}</p>
                      <p className="text-sm text-gray-500">{event.event_code}</p>
                    </div>
                  </div>
                  <p className="text-base my-3.5">{message(event)}</p>
                  <div className="mt-auto flex flex-wrap gap-2.5">
                    {lock === null && <Link href={`/client-menu/${event.id}`} className={`${btn.primary} h-11 flex-1`}>{p.done > 0 ? 'Change your menu' : 'Choose your menu'}</Link>}
                    {quote && <button onClick={() => window.open(`/quotation/${event.id}?client_preview=true`, '_blank')} className={`${lock === null ? btn.soft : btn.primary} h-11 flex-1`}>Open quotation</button>}
                    {(lock !== null || p.done > 0) && <Link href={`/client-menu/${event.id}?preview=true`} className={`${btn.soft} h-11 flex-1`}>See menu</Link>}
                    {lock === 'submitted' && <button onClick={() => handleRequestEdit(event.id)} className={`${btn.quiet} h-10 w-full`}>Ask to change the menu</button>}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
