'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import AppSidebar from '@/app/components/AppSidebar'
import CalendarPrintModal from './CalendarPrintModal'
import NewEventModal from '@/app/components/NewEventModal'
import { ChevronLeft, ChevronRight, Phone, Plus, Printer, X } from 'lucide-react'
import { guestCount } from '@/app/lib/eventStatus'
import { btn, tab, getProgress, Status, dateRange, Empty } from '@/app/components/ui'

export default function CalendarPage() {
    const router = useRouter()
    const [events, setEvents] = useState<any[]>([])
    const [currentDate, setCurrentDate] = useState(new Date())
    const [ready, setReady] = useState(false)
    const [selectedDayOverflow, setSelectedDayOverflow] = useState<{ day: Date, events: any[] } | null>(null)
    const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)
    const [isNewEventOpen, setIsNewEventOpen] = useState(false)
    const [mobileView, setMobileView] = useState<'agenda' | 'grid'>('agenda')

    useEffect(() => { fetchEvents() }, [])

    async function fetchEvents() {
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

        const { data, error } = await supabase.from('events').select('*, client:clients(id, entity_name, contact_person, mobile, email), menu_selections(pax)')
        // The page is built ahead of time, so the month is only shown once today's date is known
        setReady(true)
        if (error) alert("Could not load events: " + error.message)
        if (data) setEvents(data.filter((e: any) => e.status !== 'cancelled'))
    }

    const year = currentDate.getFullYear(); const month = currentDate.getMonth()
    const midnight = (d: Date | string) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
    const today = midnight(new Date())
    const starts = (e: any) => midnight(e.event_date)
    const ends = (e: any) => { const a = starts(e), b = midnight(e.end_date || e.event_date); return b < a ? a : b }
    const hasMenu = (e: any) => (e.menu_selections || []).length > 0

    const monthEvents = events.filter(e => starts(e) <= new Date(year, month + 1, 0) && ends(e) >= new Date(year, month, 1))
        .sort((a, b) => starts(a).getTime() - starts(b).getTime())
    const totalGuests = monthEvents.reduce((n, e) => n + guestCount(e), 0)

    // Whole weeks, so the days before and after this month show too
    const offset = new Date(year, month, 1).getDay()
    const weekCount = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7)
    const weeks = Array.from({ length: weekCount }, (_, w) => {
        const days = Array.from({ length: 7 }, (_, d) => new Date(year, month, w * 7 + d - offset + 1))
        // Put events that overlap on separate lines. Earliest first, then the longest
        const lanes: any[][] = []
        const bars = events.filter(e => starts(e) <= days[6] && ends(e) >= days[0])
            .sort((a, b) => starts(a).getTime() - starts(b).getTime() || ends(b).getTime() - ends(a).getTime())
            .map(e => {
                let lane = 0
                while ((lanes[lane] || []).some(o => starts(o) <= ends(e) && ends(o) >= starts(e))) lane++
                ;(lanes[lane] ||= []).push(e)
                const from = days.findIndex(d => d >= starts(e)), last = days.findIndex(d => d.getTime() === ends(e).getTime())
                return { e, lane, from, to: last === -1 ? 6 : last }
            })
        return { days, bars, lines: Math.min(lanes.length, 3), more: lanes.length > 3 }
    })

    const colour = (e: any) => {
        const p = getProgress(e, hasMenu(e))
        if (p.label === 'Date passed') return 'bg-gray-200 text-gray-600'
        if (p.done >= 3) return 'bg-leaf-700 text-white'
        return p.waiting ? 'bg-amber-400 text-amber-950' : 'bg-leaf-200 text-leaf-950'
    }
    const eventsOn = (d: Date) => events.filter(e => starts(e) <= d && ends(e) >= d)
    const go = (n: number) => setCurrentDate(new Date(year, month + n, 1))

    const listCard = (evt: any) => {
        const contact = evt.poc_name || evt.client?.contact_person
        const phone = evt.poc_mobile || evt.client?.mobile
        return (
            <div key={evt.id} className="rounded-[14px] bg-white p-4">
                <p className="text-lg font-bold leading-tight">{dateRange(evt.event_date, evt.end_date)}</p>
                <Link href={`/quotation/${evt.id}`} className="block text-[17px] font-semibold py-1">{evt.client?.entity_name || evt.event_code}</Link>
                <p className="text-gray-500">{[guestCount(evt) ? `${guestCount(evt).toLocaleString('en-IN')} guests` : '', evt.venue_name, evt.venue_address, evt.city, evt.state, evt.venue_zipcode].filter(Boolean).join(', ')}</p>
                {phone && <a href={`tel:${phone}`} className="mt-0.5 max-lg:min-h-10 inline-flex items-center gap-2 font-medium text-leaf-700"><Phone size={16} /> {[contact, phone].filter(Boolean).join(', ')}</a>}
                <div className="mt-3 flex items-center justify-between gap-3">
                    <Status event={evt} hasMenu={hasMenu(evt)} size={32} />
                    <div className="flex gap-2">
                        <Link href={`/client-menu/${evt.id}?preview=true`} className={btn.quiet}>Menu</Link>
                        <Link href={`/quotation/${evt.id}`} className={btn.secondary}>Open</Link>
                    </div>
                </div>
            </div>
        )
    }

    if (!ready) return <div className="min-h-dvh flex items-center justify-center text-gray-500">Loading the calendar…</div>

    return (
        <div className="flex h-dvh">
            <AppSidebar />
            <main className="flex-1 min-w-0 overflow-y-auto">
                <div className="max-w-[1500px] mx-auto px-4 lg:px-8 pt-[74px] lg:pt-7 pb-28 lg:pb-10">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-1.5 sm:gap-2 max-sm:w-full">
                            <h1 className="text-[22px] sm:text-2xl lg:text-[30px] font-bold tracking-tight whitespace-nowrap mr-auto sm:mr-2 lg:min-w-[270px]"><span className="sm:hidden">{currentDate.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span><span className="hidden sm:inline">{currentDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span></h1>
                            <button onClick={() => go(-1)} aria-label="Month before" className={`${btn.secondary} !px-2.5`}><ChevronLeft size={19} /></button>
                            <button onClick={() => setCurrentDate(new Date())} className={btn.secondary}>Today</button>
                            <button onClick={() => go(1)} aria-label="Next month" className={`${btn.secondary} !px-2.5`}><ChevronRight size={19} /></button>
                        </div>
                        <div className="flex gap-3 max-sm:w-full max-sm:[&>button]:flex-1">
                            <button onClick={() => setIsPrintModalOpen(true)} className={btn.secondary}><Printer size={17} /> <span className="sm:hidden">Print</span><span className="hidden sm:inline">Print or export</span></button>
                            <button onClick={() => setIsNewEventOpen(true)} className={btn.primary}><Plus size={18} /> New event</button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 mt-3 mb-3">
                        <p className="text-gray-500">{monthEvents.length === 0 ? 'No events this month' : `${monthEvents.length} ${monthEvents.length === 1 ? 'event' : 'events'}${totalGuests ? `, ${totalGuests.toLocaleString('en-IN')} guests` : ''}`}</p>
                        <div className="hidden lg:flex gap-5 text-sm text-gray-500">
                            {[['bg-leaf-700', 'Confirmed'], ['bg-leaf-200', 'Quotation sent'], ['bg-amber-400', 'Waiting for you']].map(([c, t]) => <span key={t} className="flex items-center gap-2"><i className={`h-3 w-3 rounded-[4px] ${c}`} />{t}</span>)}
                        </div>
                        <div className="lg:hidden flex gap-1">
                            <button onClick={() => setMobileView('agenda')} className={tab(mobileView === 'agenda')}>List</button>
                            <button onClick={() => setMobileView('grid')} className={tab(mobileView === 'grid')}>Month</button>
                        </div>
                    </div>

                    <div className={`lg:hidden ${mobileView === 'agenda' ? 'grid gap-2.5 md:grid-cols-2' : 'hidden'}`}>
                        {monthEvents.length === 0 ? <div className="rounded-[14px] bg-white md:col-span-2"><Empty title="No events this month" /></div> : monthEvents.map(listCard)}
                    </div>

                    {/* Phone month: tap a day to see its events */}
                    <div className={`lg:hidden rounded-[14px] bg-white p-2 ${mobileView === 'grid' ? '' : 'hidden'}`}>
                        <div className="grid grid-cols-7 text-center text-sm font-medium text-gray-500 py-1.5">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <span key={d}>{d}</span>)}</div>
                        <div className="grid grid-cols-7 gap-1">
                            {weeks.flatMap(w => w.days).map(d => {
                                const list = eventsOn(d), isToday = d.getTime() === today.getTime()
                                return (
                                    <button key={d.getTime()} disabled={list.length === 0} onClick={() => setSelectedDayOverflow({ day: d, events: list })}
                                        aria-label={`${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${list.length} ${list.length === 1 ? 'event' : 'events'}`}
                                        className={`h-14 rounded-lg flex flex-col items-center justify-center gap-1 ${list.length ? 'bg-leaf-50' : ''} ${d.getMonth() !== month ? 'opacity-40' : ''}`}>
                                        <span className={`min-w-7 px-1 rounded-full font-semibold ${isToday ? 'bg-ink text-white' : ''}`}>{d.getDate()}</span>
                                        <span className="flex gap-0.5 h-2">{list.slice(0, 4).map(e => <i key={e.id} className={`h-2 w-2 rounded-full ${colour(e).split(' ')[0]}`} />)}</span>
                                    </button>
                                )
                            })}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 px-1.5 pt-3 pb-1.5 text-sm text-gray-500">
                            {[['bg-leaf-700', 'Confirmed'], ['bg-leaf-200', 'Quotation sent'], ['bg-amber-400', 'Waiting for you']].map(([c, t]) => <span key={t} className="flex items-center gap-1.5"><i className={`h-2.5 w-2.5 rounded-full ${c}`} />{t}</span>)}
                        </div>
                    </div>

                    <div className="hidden lg:block overflow-x-auto">
                        <div className="min-w-[860px]">
                            <div className="grid grid-cols-7 pb-1.5 text-sm font-medium text-gray-500">
                                {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(d => <div key={d} className="px-2.5">{d}</div>)}
                            </div>
                            <div className="rounded-[14px] overflow-hidden bg-white">
                                {weeks.map((week, w) => (
                                    <div key={w} className="relative grid grid-cols-7 border-b border-gray-200 last:border-0" style={{ minHeight: Math.max(118, 40 + week.lines * 50 + (week.more ? 26 : 0)) }}>
                                        {week.days.map((d, i) => {
                                            const isToday = d.getTime() === today.getTime(), other = d.getMonth() !== month
                                            const hidden = week.bars.filter(b => b.lane >= 3 && b.from <= i && b.to >= i).length
                                            return (
                                                <div key={i} className={`flex flex-col border-r border-gray-200 last:border-0 px-1.5 py-1.5 ${other ? 'bg-[#f5f8f6] text-gray-400' : ''}`}>
                                                    <span className={`self-start px-1.5 text-[15px] font-semibold ${isToday ? 'rounded-full bg-ink px-2.5 text-white' : ''}`}>{d.getDate()}{other && (d.getDate() === 1 || (w === 0 && i === 0)) ? ` ${d.toLocaleDateString('en-GB', { month: 'short' })}` : ''}</span>
                                                    {hidden > 0 && <button onClick={() => setSelectedDayOverflow({ day: d, events: eventsOn(d) })} className="mt-auto self-start rounded px-1.5 text-sm font-semibold text-leaf-700 hover:underline">{hidden} more</button>}
                                                </div>
                                            )
                                        })}
                                        {week.bars.filter(b => b.lane < 3).map(({ e, lane, from, to }) => (
                                            <Link key={e.id} href={`/quotation/${e.id}`} title={`${e.client?.entity_name || ''}, ${e.event_code}, ${getProgress(e, hasMenu(e)).label}`}
                                                className={`absolute h-[46px] overflow-hidden rounded-lg px-2.5 py-1 leading-tight hover:brightness-95 ${colour(e)}`}
                                                style={{ top: 35 + lane * 50, left: `calc(${from / 7 * 100}% + 4px)`, width: `calc(${(to - from + 1) / 7 * 100}% - 9px)` }}>
                                                <span className="block truncate text-[14.5px] font-semibold">{e.client?.entity_name || e.event_code}</span>
                                                <span className="block truncate text-[13.5px]">{guestCount(e) ? `${guestCount(e).toLocaleString('en-IN')} guests` : getProgress(e, hasMenu(e)).label}</span>
                                            </Link>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </main>

            {selectedDayOverflow && (
                <div className="sheet fixed inset-0 z-[200] flex items-center justify-center p-4 bg-night/50">
                    <div className="bg-ground rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[85dvh]">
                        <div className="px-5 py-4 bg-white flex justify-between items-center border-b border-gray-200">
                            <h2 className="text-lg font-semibold">{selectedDayOverflow.day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
                            <button onClick={() => setSelectedDayOverflow(null)} aria-label="Close" className="tap p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"><X size={20} /></button>
                        </div>
                        <div className="p-3 overflow-y-auto space-y-2.5">{selectedDayOverflow.events.map(listCard)}</div>
                    </div>
                </div>
            )}

            {isNewEventOpen && <NewEventModal onClose={() => setIsNewEventOpen(false)} onSuccess={fetchEvents} />}
            <CalendarPrintModal
                isOpen={isPrintModalOpen}
                onClose={() => setIsPrintModalOpen(false)}
                events={events}
                currentDate={currentDate}
            />
        </div>
    )
}
