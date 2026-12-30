'use client'
import { useEffect, useState, useMemo } from 'react'
import AppSidebar from '@/app/components/AppSidebar'
import { getActivityLogs, LogEntry } from '@/app/lib/audit'
import { supabase } from '@/app/lib/supabase'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { field, tab, Empty } from '@/app/components/ui'
import { useRouter } from 'next/navigation'

export default function ActivityLogsPage() {
  const router = useRouter()
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [events, setEvents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'quotes' | 'menus' | 'status'>('all')

  useEffect(() => {
    async function loadLogs() {
      setLoading(true)

      // Auth & Role check: staff only
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        router.push('/login')
        return
      }
      const { data: clientUser } = await supabase.from('clients').select('id').eq('auth_user_id', session.user.id).maybeSingle()
      if (clientUser) {
        router.replace('/portal/dashboard')
        return
      }

      const data = await getActivityLogs(300)
      setLogs(data)

      const { data: evts } = await supabase.from('events').select('id, event_code')
      if (evts) setEvents(evts)

      setLoading(false)
    }
    loadLogs()
  }, [router])

  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      // 1. Category filter
      if (categoryFilter === 'quotes') {
        const isQuote = log.action.toLowerCase().includes('quote') || log.action.toLowerCase().includes('version') || log.action.toLowerCase().includes('revert')
        if (!isQuote) return false
      } else if (categoryFilter === 'menus') {
        const isMenu = log.action.toLowerCase().includes('menu')
        if (!isMenu) return false
      } else if (categoryFilter === 'status') {
        const isStatus = log.action.toLowerCase().includes('accept') || log.action.toLowerCase().includes('reject') || log.action.toLowerCase().includes('cancel') || log.action.toLowerCase().includes('confirm') || log.action.toLowerCase().includes('status')
        if (!isStatus) return false
      }

      // 2. Search text
      if (!search.trim()) return true
      const q = search.toLowerCase()
      return (
        (log.actorName && log.actorName.toLowerCase().includes(q)) ||
        (log.clientName && log.clientName.toLowerCase().includes(q)) ||
        (log.action && log.action.toLowerCase().includes(q)) ||
        (log.districtState && log.districtState.toLowerCase().includes(q)) ||
        (log.eventCode && log.eventCode.toLowerCase().includes(q)) ||
        (log.details && log.details.toLowerCase().includes(q))
      )
    })
  }, [logs, categoryFilter, search])

  // One heading for each day
  const dayOf = (t?: string) => t ? new Date(t).toDateString() : ''
  const dayName = (t?: string) => {
    if (!t) return 'No date'
    const d = new Date(t), now = new Date(), y = new Date(now.getTime() - 864e5)
    if (d.toDateString() === now.toDateString()) return 'Today'
    if (d.toDateString() === y.toDateString()) return 'Yesterday'
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
  }

  return (
    <div className="flex h-dvh">
      <AppSidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-5xl px-4 lg:px-8 pt-[74px] lg:pt-7 pb-28 lg:pb-14">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl lg:text-[30px] font-bold tracking-tight">Activity</h1>
            <label className="relative w-full sm:w-72">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input placeholder="Find a person, client or event" value={search} onChange={e => setSearch(e.target.value)} className={`${field} w-full pl-9`} />
            </label>
          </div>
          <div className="flex gap-1 overflow-x-auto mt-4 mb-3">
            {([['all', 'Everything'], ['quotes', 'Quotations'], ['menus', 'Menus'], ['status', 'Confirmed and cancelled']] as const).map(([id, label]) => (
              <button key={id} onClick={() => setCategoryFilter(id)} className={tab(categoryFilter === id)}>{label}</button>
            ))}
          </div>

          {loading ? <div className="rounded-[14px] bg-white py-14 text-center text-gray-500">Loading…</div>
            : filteredLogs.length === 0 ? <div className="rounded-[14px] bg-white"><Empty title={search ? `Nothing found for “${search}”` : 'Nothing here yet'}>{!search && 'Changes to events, menus and quotations show here.'}</Empty></div>
            : filteredLogs.map((log, idx) => {
              const eventId = log.eventId || events.find(e => e.event_code === log.eventCode)?.id
              const first = idx === 0 || dayOf(filteredLogs[idx - 1].timestamp) !== dayOf(log.timestamp)
              const last = idx === filteredLogs.length - 1 || dayOf(filteredLogs[idx + 1].timestamp) !== dayOf(log.timestamp)
              const name = (log.actorName || 'System').replace(/\s*\(.*\)$/, '')
              return (
                <div key={log.id || idx}>
                  {first && <h2 className="text-[17px] font-semibold mt-5 mb-2">{dayName(log.timestamp)}</h2>}
                  <div className={`grid grid-cols-[52px_1fr] sm:grid-cols-[60px_1fr_auto] gap-x-3 bg-white px-5 py-3.5 ${first ? 'rounded-t-[14px]' : 'border-t border-gray-200'} ${last ? 'rounded-b-[14px]' : ''}`}>
                    <span className="text-gray-500">{log.timestamp && new Date(log.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                    <div className="min-w-0">
                      <p title={log.actorName}><b className="font-semibold">{name}</b>: {log.action}</p>
                      {log.details && <p className="text-gray-500 break-words">{log.details}</p>}
                    </div>
                    <div className="col-start-2 sm:col-start-3 sm:text-right">
                      {eventId ? <Link href={`/quotation/${eventId}`} className="taplink font-medium text-leaf-700 hover:underline underline-offset-4">{log.clientName || log.eventCode}</Link> : <span className="font-medium">{log.clientName || log.eventCode}</span>}
                      <p className="text-sm text-gray-500" title={log.districtState}>{log.eventCode}</p>
                    </div>
                  </div>
                </div>
              )
            })}
        </div>
      </main>
    </div>
  )
}
