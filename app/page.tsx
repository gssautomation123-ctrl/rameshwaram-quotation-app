'use client'
import { useState, useEffect } from 'react'
import { Plus, Search, EllipsisVertical, Eye, Pencil, Link2, Lock, LockOpen, Check, X } from 'lucide-react'
import { supabase } from '@/app/lib/supabase'
import AppSidebar from './components/AppSidebar'
import NewEventModal from './components/NewEventModal'
import { getMenuLock } from '@/app/lib/menuRules'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { getActivityLogs, getCurrentActorName, LogEntry } from '@/app/lib/audit'
import { isEventClosed, isEventToday, getComputedEventStatus, guestCount } from '@/app/lib/eventStatus'
import { btn, field, tab, getProgress, Status, FlowerKey, nice, dateRange, daysAway, toast, Empty } from './components/ui'
import { mustSave, recordActivity, errorText } from '@/app/lib/saveCheck'

export default function Dashboard() {
  const [events, setEvents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [view, setView] = useState<'upcoming' | 'waiting' | 'confirmed' | 'past'>('upcoming')
  const [search, setSearch] = useState('')

  // Internal Notes State
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [noteText, setNoteText] = useState('')
  const [savingNote, setSavingNote] = useState(false)

  // Menu State
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null)

  // Activity Logs State
  const [recentLogs, setRecentLogs] = useState<LogEntry[]>([])
  const [logsLoading, setLogsLoading] = useState(true)

  const router = useRouter()

  // --- LOGIC ---
  async function fetchEvents() {
    setLoading(true)
    
    // Auth & Role check
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) {
      router.push('/login')
      return
    }
    
    const { data: clientUser } = await supabase.from('clients').select('id').eq('auth_user_id', session.user.id).single()
    if (clientUser) {
      router.replace('/portal/dashboard')
      return
    }

    const { data, error } = await supabase.from('events').select(`*, clients(entity_name, contact_person), menu_selections(category_title, pax)`).order('created_at', { ascending: false })
    if (error) alert("Could not load events: " + error.message)
    if (data) { setEvents(data as any) }
    setLoading(false)
  }

  async function fetchLogs() {
    setLogsLoading(true)
    const logs = await getActivityLogs(6)
    setRecentLogs(logs)
    setLogsLoading(false)
  }

  const handleStatusChange = async (id: string, newStatus: string) => {
    setActiveMenuId(null)
    if (newStatus === 'cancelled' && !window.confirm("Cancel this event? The client will see it as cancelled.")) return
    try {
      await mustSave(supabase.from('events').update({ status: newStatus }).eq('id', id).select('id'))
    } catch (e) {
      alert("The status was not changed: " + errorText(e))
      return
    }
    
    // Audit Logging
    const target = (events as any[]).find(e => e.id === id)
    if (target) {
      const adminName = await getCurrentActorName()
      const clientEntity = target.clients?.entity_name || 'Client'
      const actionTitle = newStatus === 'confirmed' ? 'Event Accepted' : (newStatus === 'cancelled' ? 'Event Rejected' : `Status: ${newStatus}`)
      const districtState = [target.city, target.state].filter(Boolean).join(', ') || 'Karnataka'
      
      await recordActivity({
        actorName: adminName,
        clientName: clientEntity,
        action: actionTitle,
        districtState,
        eventStartDate: target.event_date,
        eventCode: target.event_code || 'EVENT',
        details: `Event marked as ${newStatus} by ${adminName}`,
      })
    }

    fetchEvents()
    fetchLogs()
  }

  const handleApproveEdit = async (id: string) => {
    setActiveMenuId(null)
    const confirmed = window.confirm("Let the client change their menu again?")
    if (!confirmed) return
    try {
      // menu_locked: false also lets the client edit inside the usual 2-day limit, because staff approved it
      await mustSave(supabase.from('events').update({
        status: 'draft', quote_status: 'draft', quote_submitted: false, menu_locked: false
      }).eq('id', id).select('id'))
    } catch (e) {
      alert("The edit request was not approved: " + errorText(e))
      return
    }

    const target = (events as any[]).find(e => e.id === id)
    if (target) {
      const adminName = await getCurrentActorName()
      await recordActivity({
        actorName: adminName,
        clientName: target.clients?.entity_name || 'Client',
        action: 'Approved Menu Edit',
        districtState: [target.city, target.state].filter(Boolean).join(', ') || 'Karnataka',
        eventStartDate: target.event_date,
        eventCode: target.event_code || 'EVENT',
        details: 'Admin approved menu edit request for client',
      })
    }

    fetchEvents()
    fetchLogs()
  }

  const handleToggleMenuLock = async (event: any) => {
    setActiveMenuId(null)
    const nextState = !getMenuLock(event) // the same rule the client's page follows
    try {
      await mustSave(supabase.from('events').update({ menu_locked: nextState }).eq('id', event.id).select('id'))
    } catch (e) {
      alert("The menu lock was not changed: " + errorText(e))
      return
    }

    const adminName = await getCurrentActorName()
    await recordActivity({
      actorName: adminName,
      clientName: event.clients?.entity_name || 'Client',
      action: nextState ? 'Locked Menu' : 'Unlocked Menu',
      districtState: [event.city, event.state].filter(Boolean).join(', ') || 'Karnataka',
      eventStartDate: event.event_date,
      eventCode: event.event_code || 'EVENT',
      details: nextState ? 'Admin locked menu editing for client' : 'Admin unlocked menu editing to allow client edits',
    })

    fetchEvents()
    fetchLogs()
  }

  const startEditingNote = (event: any) => { setEditingNoteId(event.id); setNoteText(event.internal_notes || '') }

  const saveNote = async (id: string) => {
    setSavingNote(true)
    try {
      await mustSave(supabase.from('events').update({ internal_notes: noteText }).eq('id', id).select('id'))
    } catch (e) {
      alert("The note was not saved: " + errorText(e))
      setSavingNote(false)
      return
    }
    
    const target = (events as any[]).find(e => e.id === id)
    if (target) {
      const adminName = await getCurrentActorName()
      await recordActivity({
        actorName: adminName,
        clientName: target.clients?.entity_name || 'Client',
        action: 'Updated Internal Note',
        districtState: [target.city, target.state].filter(Boolean).join(', ') || 'Karnataka',
        eventStartDate: target.event_date,
        eventCode: target.event_code || 'EVENT',
        details: noteText ? `Note updated: "${noteText}"` : 'Cleared internal notes',
      })
    }
    
    setSavingNote(false)
    setEditingNoteId(null)
    fetchEvents()
    fetchLogs()
  }

  const copyClientLink = (eventId: string) => {
    navigator.clipboard.writeText(`${window.location.origin}/client-menu/${eventId}`)
      .then(() => toast('Menu link copied'))
  }

  useEffect(() => {
    const handleClickOutside = (event: any) => { if (!event.target.closest?.('[data-more]')) setActiveMenuId(null) }
    document.addEventListener("mousedown", handleClickOutside); return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  useEffect(() => {
    fetchEvents()
    fetchLogs()

    const handleRealtimeActivity = () => {
      fetchLogs()
      fetchEvents()
    }

    window.addEventListener('activity_logged', handleRealtimeActivity)
    window.addEventListener('quotation_version_saved', handleRealtimeActivity)

    return () => {
      window.removeEventListener('activity_logged', handleRealtimeActivity)
      window.removeEventListener('quotation_version_saved', handleRealtimeActivity)
    }
  }, [])

  // ---------- What to show ----------
  const hasMenu = (e: any) => (e.menu_selections || []).length > 0
  const isPast = (e: any) => isEventClosed(e) || getComputedEventStatus(e) === 'cancelled'
  const isWaiting = (e: any) => !isPast(e) && getProgress(e, hasMenu(e)).waiting

  const open = events.filter(e => !isPast(e))
  const lists = {
    upcoming: open,
    waiting: events.filter(isWaiting),
    confirmed: open.filter(e => e.status === 'confirmed'),
    past: events.filter(isPast),
  }
  const byDate = (a: any, b: any) => (new Date(a.event_date).getTime() - new Date(b.event_date).getTime()) * (view === 'past' ? -1 : 1)
  const q = search.trim().toLowerCase()
  const found = (e: any) => [e.event_code, e.clients?.entity_name, e.clients?.contact_person, e.venue_name, e.venue_address, e.city, e.internal_notes].some(v => (v || '').toLowerCase().includes(q))
  // Searching looks through every event, not only the open tab
  const shown = (q ? events.filter(found) : lists[view]).slice().sort(byDate)
  const today = events.filter(e => isEventToday(e) && e.status === 'confirmed')

  const mealsText = (e: any) => {
    const meals = (e.menu_selections || []) as any[]
    const label = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).replace('Sept', 'Sep')
    const now = meals.filter(m => (m.category_title || '').includes(`(${label})`))
    const names = [...new Set((now.length ? now : meals).map(m => nice((m.category_title || '').split(' - ').pop()).toLowerCase()))]
    return names.length ? names.join(' and ').replace(/ and (?=.* and )/g, ', ') : 'event'
  }

  const venue = (e: any) => [e.venue_name, e.city].filter(Boolean).join(', ')
  const fullVenue = (e: any) => [e.venue_name, e.venue_address, e.city, e.state, e.venue_zipcode ? 'PIN: ' + e.venue_zipcode : ''].filter(Boolean).join(', ')

  const mainAction = (e: any) => {
    const p = getProgress(e, hasMenu(e))
    const style = `${p.waiting && !isPast(e) ? btn.primary : btn.secondary} w-full sm:w-auto`
    if (isPast(e)) return <Link href={`/quotation/${e.id}`} className={style}>View</Link>
    if (p.label === 'Change requested') return <button onClick={() => handleApproveEdit(e.id)} className={style}>Allow change</button>
    if (p.label === 'No menu yet') return <button onClick={() => copyClientLink(e.id)} className={style}>Copy menu link</button>
    if (p.label === 'Menu to review') return <Link href={`/quotation/${e.id}`} className={style}>Review menu</Link>
    return <Link href={`/quotation/${e.id}`} className={style}>Open</Link>
  }

  const moreItem = 'w-full flex items-center gap-3 px-4 h-12 lg:h-11 text-left text-[14.5px] font-medium hover:bg-gray-50'
  const moreMenu = (e: any, up: boolean) => (
    <div className="relative" data-more>
      <button onClick={() => setActiveMenuId(activeMenuId === e.id ? null : e.id)} aria-label={`More for ${e.clients?.entity_name || 'event'}`} aria-expanded={activeMenuId === e.id}
        className="h-10 w-9 tap -mr-2 flex items-center justify-center rounded-lg text-gray-500 hover:text-ink hover:bg-gray-100"><EllipsisVertical size={19} /></button>
      {activeMenuId === e.id && <div className="lg:hidden fixed inset-0 z-[100] bg-night/50" onClick={() => setActiveMenuId(null)} />}
      {activeMenuId === e.id && (
        <div className={`z-[101] bg-white py-1.5 shadow-xl max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:rounded-t-[18px] max-lg:pb-[max(12px,env(safe-area-inset-bottom))] lg:absolute lg:right-0 lg:w-60 lg:rounded-xl lg:border lg:border-gray-200 ${up ? 'lg:bottom-full lg:mb-1' : 'lg:top-full lg:mt-1'}`}>
          <p className="lg:hidden px-4 pt-2.5 pb-2 text-lg font-semibold">{e.clients?.entity_name || 'Event'}</p>
          <Link href={`/quotation/${e.id}`} className={moreItem}><Eye size={17} /> {isEventClosed(e) ? 'View quotation' : 'Open quotation'}</Link>
          <Link href={`/client-menu/${e.id}?preview=true`} target="_blank" className={moreItem}><Eye size={17} /> See the menu</Link>
          <button onClick={() => { setActiveMenuId(null); copyClientLink(e.id) }} className={moreItem}><Link2 size={17} /> Copy menu link</button>
          {!isEventClosed(e) && (
            <>
              <Link href={`/quotation/${e.id}?tab=settings`} className={moreItem}><Pencil size={17} /> Edit event details</Link>
              {e.status !== 'cancelled' && <button onClick={() => handleToggleMenuLock(e)} className={moreItem}>{getMenuLock(e) ? <><LockOpen size={17} /> Unlock menu for client</> : <><Lock size={17} /> Lock menu for client</>}</button>}
              <div className="my-1.5 border-t border-gray-200" />
              <button onClick={() => handleStatusChange(e.id, 'confirmed')} className={`${moreItem} text-leaf-700`}><Check size={17} /> Confirm event</button>
              <button onClick={() => handleStatusChange(e.id, 'cancelled')} className={`${moreItem} text-red-700`}><X size={17} /> Cancel event</button>
            </>
          )}
        </div>
      )}
    </div>
  )

  const note = (e: any) => editingNoteId === e.id ? (
    <input autoFocus aria-label="Note" className={`${field} w-full`} value={noteText} disabled={savingNote} onChange={ev => setNoteText(ev.target.value)}
      onBlur={() => saveNote(e.id)} onKeyDown={ev => ev.key === 'Enter' && ev.currentTarget.blur()} />
  ) : (
    <button onClick={() => startEditingNote(e)} title="Click to change the note" className={`text-left text-[14.5px] max-lg:py-2 max-lg:-my-1 max-lg:min-h-10 line-clamp-2 hover:underline underline-offset-4 decoration-gray-300 ${e.internal_notes ? '' : 'text-gray-500'}`}>
      {e.internal_notes || 'Add a note'}
    </button>
  )

  const emptyText = { upcoming: 'No events coming up', waiting: 'Nothing is waiting for you', confirmed: 'No confirmed events yet', past: 'No past events' }

  return (
    <div className="flex h-dvh">
      <AppSidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-[1500px] mx-auto px-4 lg:px-8 pt-[74px] lg:pt-7 pb-28 lg:pb-14">

          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl lg:text-[30px] font-bold tracking-tight">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
            <div className="flex gap-3 w-full sm:w-auto">
              <label className="relative flex-1 sm:w-64">
                <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a client or event" className={`${field} w-full pl-9`} />
              </label>
              <button onClick={() => setIsModalOpen(true)} className={btn.primary}><Plus size={18} /> New event</button>
            </div>
          </div>

          {today.map(e => (
            <section key={e.id} className="mt-4 rounded-[14px] bg-night text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg lg:text-xl font-semibold">Today: {mealsText(e)}{guestCount(e) ? ` for ${guestCount(e).toLocaleString('en-IN')}` : ''}, {e.clients?.entity_name}</h2>
                <p className="text-[#bfd6ca]">{[venue(e), e.internal_notes].filter(Boolean).join('. ')}</p>
              </div>
              <Link href={`/quotation/${e.id}`} className={`${btn.secondary} border-transparent`}>Open quotation</Link>
            </section>
          ))}

          <div className="flex items-center justify-between gap-4 mt-6 mb-2.5">
            <div className="flex gap-1 overflow-x-auto -mx-1 px-1">
              {([['upcoming', 'Coming up'], ['waiting', 'Waiting for you'], ['confirmed', 'Confirmed'], ['past', 'Past']] as const).map(([id, label]) => (
                <button key={id} onClick={() => { setView(id); setSearch('') }} className={tab(!q && view === id)}>{label} {lists[id].length > 0 && lists[id].length}</button>
              ))}
            </div>
            <div className="hidden xl:block"><FlowerKey /></div>
          </div>

          {loading && events.length === 0 ? (
            <div className="rounded-[14px] bg-white py-14 text-center text-gray-500">Loading events…</div>
          ) : shown.length === 0 ? (
            <div className="rounded-[14px] bg-white">{q ? <Empty title={`Nothing found for “${search}”`}>Try the client name, venue or event code.</Empty> : <Empty title={emptyText[view]}>{view === 'upcoming' && 'Press New event to add one.'}</Empty>}</div>
          ) : (
            <>
              {/* Computer */}
              <div className="hidden lg:block rounded-[14px] bg-white">
                {shown.map((e, i) => (
                  <div key={e.id} className={`grid grid-cols-[104px_1.5fr_64px_1.1fr_176px_178px] gap-3.5 items-center pl-5 pr-4 py-4 min-h-[88px] border-b border-gray-200 last:border-0 first:rounded-t-[14px] last:rounded-b-[14px] ${isWaiting(e) ? 'bg-[#fffcf2]' : ''}`}>
                    <div>
                      <div className="text-xl font-bold leading-tight [font-stretch:90%]">{dateRange(e.event_date, e.end_date)}</div>
                      <div className="text-sm text-gray-500">{daysAway(e.event_date, e.end_date)}</div>
                    </div>
                    <div className="min-w-0">
                      <Link href={`/quotation/${e.id}`} className="block truncate text-[16.5px] font-semibold hover:underline underline-offset-4">{e.clients?.entity_name || 'Unknown client'}</Link>
                      <div className="truncate text-sm text-gray-500" title={`${fullVenue(e)} (${e.event_code})`}>{venue(e) || e.event_code}</div>
                    </div>
                    <div>{guestCount(e) > 0 && <><div className="text-[17px] font-bold leading-tight">{guestCount(e).toLocaleString('en-IN')}</div><div className="text-sm text-gray-500">guests</div></>}</div>
                    <div className="min-w-0">{note(e)}</div>
                    <Status event={e} hasMenu={hasMenu(e)} />
                    <div className="flex items-center justify-end gap-1.5">{mainAction(e)}{moreMenu(e, i >= shown.length - 3 && shown.length > 4)}</div>
                  </div>
                ))}
              </div>

              {/* Phone and tablet */}
              <div className="lg:hidden grid gap-2.5 md:grid-cols-2">
                {shown.map(e => (
                  <div key={e.id} className="rounded-[14px] bg-white p-4 flex flex-col gap-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/quotation/${e.id}`} className="block py-1.5 -my-1.5 text-lg font-semibold leading-snug">{e.clients?.entity_name || 'Unknown client'}</Link>
                        <div className="text-[15px] text-gray-500">{[`${dateRange(e.event_date, e.end_date)}`, guestCount(e) ? `${guestCount(e).toLocaleString('en-IN')} guests` : '', e.city].filter(Boolean).join(', ')}</div>
                      </div>
                      {moreMenu(e, false)}
                    </div>
                    {note(e)}
                    <div className="mt-auto flex items-center justify-between gap-3">
                      <Status event={e} hasMenu={hasMenu(e)} size={34} />
                      <div>{mainAction(e)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="flex items-baseline justify-between mt-9 mb-2.5">
            <h2 className="text-lg font-semibold">Latest activity</h2>
            <Link href="/logs" className="py-2.5 -my-2.5 font-semibold text-leaf-700 hover:underline underline-offset-4">See all</Link>
          </div>
          <div className="rounded-[14px] bg-white px-5">
            {logsLoading && recentLogs.length === 0 ? <p className="py-6 text-gray-500">Loading…</p> : recentLogs.length === 0 ? <p className="py-6 text-gray-500">Changes to events, menus and quotations will show here.</p> : recentLogs.map((log, i) => {
              const id = log.eventId || events.find(e => e.event_code === log.eventCode)?.id
              return (
                <div key={log.id || i} className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-x-6 py-3 border-b border-gray-200 last:border-0">
                  <p className="min-w-0"><b className="font-semibold">{(log.actorName || 'System').replace(/\s*\(.*\)$/, '')}</b>: {log.action}{log.clientName && <>, {id ? <Link href={`/quotation/${id}`} className="text-leaf-700 font-medium hover:underline underline-offset-4">{log.clientName}</Link> : log.clientName}</>}
                    {log.details && <span className="block text-sm text-gray-500 break-words">{log.details}</span>}</p>
                  <span className="text-sm text-gray-500 whitespace-nowrap">{log.timestamp && new Date(log.timestamp).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              )
            })}
          </div>
        </div>
      </main>

      {isModalOpen && <NewEventModal onClose={() => setIsModalOpen(false)} onSuccess={fetchEvents} />}
    </div>
  )
}
