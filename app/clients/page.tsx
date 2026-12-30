'use client'
import { useEffect, useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { Client } from '@/app/types'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import AppSidebar from '@/app/components/AppSidebar'
import { INDIAN_STATES } from '@/app/lib/locations'
import { mustSave, errorText } from '@/app/lib/saveCheck'
import ClientPrintModal from './ClientPrintModal'
import { Mail, Phone, Printer, Search, X } from 'lucide-react'
import { btn, field, getProgress, Flower, dateRange, daysAway, Empty } from '@/app/components/ui'

export default function ClientManagerPage() {
  const router = useRouter()
  const [clients, setClients] = useState<Client[]>([])
  const [events, setEvents] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [editingClient, setEditingClient] = useState<Client | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false)

  useEffect(() => { fetchClients() }, [])
  async function fetchClients() {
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

    const { data, error } = await supabase.from('clients').select('*').order('entity_name'); 
    if (error) alert("Could not load clients: " + error.message)
    if (data) setClients(data as any); 
    const { data: booked } = await supabase.from('events').select('id, client_id, event_date, end_date, status, quote_status, quote_submitted, menu_selections(count)').neq('status', 'cancelled').order('event_date')
    setEvents(booked || [])
    setLoading(false) 
  }
  async function updateClient() {
    if (!editingClient) return;
    if (!editingClient.contact_person || editingClient.contact_person.trim() === '') {
      return alert("Please add the contact person.")
    }
    if (editingClient.gst_number && editingClient.gst_number.length !== 15) {
      return alert("GSTIN must be exactly 15 characters, or left empty.")
    }
    try {
      await mustSave(supabase.from('clients').update({ ...editingClient }).eq('id', editingClient.id).select('id'))
    } catch (e) {
      return alert("The client was not saved: " + errorText(e))
    }
    setEditingClient(null);
    fetchClients()
  }
  const term = searchTerm.trim().toLowerCase()
  const filtered = clients.filter(c => [c.entity_name, c.contact_person, c.mobile, c.email, (c as any).city].some(v => (v || '').toLowerCase().includes(term)))

  // The next event, or else the last one they had
  const eventOf = (id: string) => {
    const theirs = events.filter(e => e.client_id === id)
    const now = new Date(); now.setHours(0, 0, 0, 0)
    const next = theirs.find(e => new Date(e.end_date || e.event_date) >= now)
    return { next, last: next ? null : theirs[theirs.length - 1] }
  }
  const nextEvent = (id: string) => {
    const { next, last } = eventOf(id)
    if (!next) return <span className="text-gray-500">{last ? `None booked. Last one ${dateRange(last.event_date, last.end_date)} ${new Date(last.event_date).getFullYear()}` : 'None yet'}</span>
    const p = getProgress(next, (next.menu_selections?.[0]?.count || 0) > 0)
    return (
      <Link href={`/quotation/${next.id}`} className="flex items-center gap-2.5 group">
        <Flower done={p.done} waiting={p.waiting} />
        <span className="leading-tight"><b className="block font-semibold group-hover:underline underline-offset-4">{daysAway(next.event_date, next.end_date) === 'Today' ? 'Today' : dateRange(next.event_date, next.end_date, 'long')}</b><span className="text-sm text-gray-500">{p.label}</span></span>
      </Link>
    )
  }
  const actions = (c: Client) => (
    <div className="flex items-center gap-2 lg:justify-end">
      {c.mobile && <a href={`tel:${c.mobile}`} title={`Call ${c.mobile}`} aria-label={`Call ${c.entity_name}`} className={`${btn.secondary} !px-2.5`}><Phone size={17} /></a>}
      {c.email && <a href={`mailto:${c.email}`} title={`Email ${c.email}`} aria-label={`Email ${c.entity_name}`} className={`${btn.secondary} !px-2.5`}><Mail size={17} /></a>}
      <button onClick={() => setEditingClient(c)} className={btn.secondary}>Edit</button>
    </div>
  )
  const set = (key: string, value: string) => editingClient && setEditingClient({ ...editingClient, [key]: value } as Client)
  const val = (key: string) => (editingClient as any)?.[key] || ''
  const label = 'block text-sm font-medium text-gray-600'
  const input = `${field} w-full mt-1`

  return (
    <div className="flex h-dvh">
      <AppSidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-[1500px] mx-auto px-4 lg:px-8 pt-[74px] lg:pt-7 pb-28 lg:pb-14">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <h1 className="text-2xl lg:text-[30px] font-bold tracking-tight">Clients</h1>
            <div className="flex gap-3 w-full sm:w-auto">
              <label className="relative flex-1 sm:w-72">
                <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input className={`${field} w-full pl-9`} placeholder="Find by name, phone or email" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
              </label>
              <button onClick={() => setIsPrintModalOpen(true)} className={btn.secondary}><Printer size={17} /> <span className="hidden sm:inline">Print or export</span><span className="sm:hidden">Print</span></button>
            </div>
          </div>

          {loading ? <div className="rounded-[14px] bg-white py-14 text-center text-gray-500">Loading clients…</div>
            : filtered.length === 0 ? <div className="rounded-[14px] bg-white"><Empty title={term ? `Nobody found for “${searchTerm}”` : 'No clients yet'}>{!term && 'Clients are added when you make a new event.'}</Empty></div>
            : <>
              <div className="hidden lg:block rounded-[14px] bg-white overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-[#f5f8f6] text-sm text-gray-500 border-b border-gray-200">
                    <tr>{['Client', 'Contact', 'Next event', 'GSTIN', ''].map(h => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody className="text-[15px]">
                    {filtered.map(c => (
                      <tr key={c.id} className="border-b border-gray-200 last:border-0">
                        <td className="px-5 py-4"><b className="block text-[16.5px] font-semibold">{c.entity_name}</b><span className="text-sm text-gray-500">{(c as any).city}</span></td>
                        <td className="px-5 py-4">{[c.contact_person, c.mobile].filter(Boolean).join(', ')}<span className="block text-sm text-gray-500">{c.email}</span></td>
                        <td className="px-5 py-4">{nextEvent(c.id)}</td>
                        <td className="px-5 py-4">{c.gst_number || <button onClick={() => setEditingClient(c)} className="text-sm font-semibold text-leaf-700 hover:underline underline-offset-4">Add GSTIN</button>}</td>
                        <td className="px-5 py-4">{actions(c)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="lg:hidden grid gap-2.5 md:grid-cols-2">
                {filtered.map(c => (
                  <div key={c.id} className="rounded-[14px] bg-white p-4 flex flex-col gap-3">
                    <div><h2 className="text-lg font-semibold leading-snug">{c.entity_name}</h2><p className="text-gray-500 break-words">{[c.contact_person, c.mobile, c.email].filter(Boolean).join(', ')}</p>{c.gst_number && <p className="text-gray-500">GSTIN {c.gst_number}</p>}</div>
                    <div className="mt-auto flex items-center justify-between gap-3">{nextEvent(c.id)}{actions(c)}</div>
                  </div>
                ))}
              </div>
            </>}
        </div>
      </main>

      {editingClient && (
        <div className="sheet fixed inset-0 bg-night/50 flex items-center justify-center p-3 sm:p-4 z-[60]">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl max-h-[92dvh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
              <h2 className="text-lg font-semibold">Edit client</h2>
              <button onClick={() => setEditingClient(null)} aria-label="Close" className="tap p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"><X size={20} /></button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4 overflow-y-auto p-5">
              <label className={`${label} sm:col-span-2`}>Client name<input className={input} value={val('entity_name')} onChange={e => set('entity_name', e.target.value)} /></label>
              <label className={label}>Contact person<input className={input} value={val('contact_person')} onChange={e => set('contact_person', e.target.value)} /></label>
              <label className={label}>Mobile<input inputMode="tel" className={input} value={val('mobile')} onChange={e => set('mobile', e.target.value)} /></label>
              <label className={`${label} sm:col-span-2`}>Email<input inputMode="email" autoCapitalize="none" className={input} value={val('email')} onChange={e => set('email', e.target.value)} /></label>
              <label className={`${label} sm:col-span-2`}>GSTIN {val('gst_number') && <span className="font-normal text-gray-500">({val('gst_number').length} of 15)</span>}
                <input className={input} maxLength={15} placeholder="15 letters and numbers" value={val('gst_number')} onChange={e => set('gst_number', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15))} /></label>
              <label className={label}>State
                <select className={input} value={val('state')} onChange={e => setEditingClient({ ...editingClient, state: e.target.value, city: '' })}>
                  <option value="">Choose a state</option>
                  {Object.keys(INDIAN_STATES).map(s => <option key={s} value={s}>{s}</option>)}
                </select></label>
              <label className={label}>City
                <select className={input} value={val('city')} onChange={e => set('city', e.target.value)} disabled={!editingClient.state}>
                  <option value="">Choose a city</option>
                  {/* Keep a city that is not in the list, so it is not shown as empty */}
                  {val('city') && !INDIAN_STATES[editingClient.state as string]?.includes(val('city')) && <option value={val('city')}>{val('city')}</option>}
                  {editingClient.state && INDIAN_STATES[editingClient.state]?.map(c => <option key={c} value={c}>{c}</option>)}
                </select></label>
              <label className={`${label} sm:col-span-2`}>Address<textarea rows={3} className={`${field} w-full mt-1 h-auto py-2`} value={val('address')} onChange={e => set('address', e.target.value)} /></label>
            </div>
            <div className="flex justify-end gap-2.5 px-5 py-4 border-t border-gray-200">
              <button onClick={() => setEditingClient(null)} className={btn.secondary}>Cancel</button>
              <button onClick={updateClient} className={btn.primary}>Save changes</button>
            </div>
          </div>
        </div>
      )}

      {/* Client Master Print / Excel Export Modal */}
      <ClientPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        allClients={clients}
        filteredClients={filtered}
        searchTerm={searchTerm}
      />
    </div>
  )
}