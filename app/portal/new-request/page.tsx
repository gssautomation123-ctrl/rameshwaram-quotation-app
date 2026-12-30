'use client'
import { ArrowLeft } from 'lucide-react'
import { venueLink, type VenueLocation } from '@/app/lib/venueLocation'
import { btn, field } from '@/app/components/ui'
import { useState, useEffect } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { INDIAN_STATES, buildEventCode } from '@/app/lib/locations'
import { portalRequest } from '@/app/lib/portalApi'
import { mustSave, errorText } from '@/app/lib/saveCheck'
import dynamic from 'next/dynamic'

// Load map dynamically
const EventMap = dynamic(() => import('@/app/components/EventMap'), {
  ssr: false,
  loading: () => <div className="h-64 bg-gray-200 rounded-xl flex items-center justify-center text-ink font-semibold">Loading Map...</div>
})

export default function NewRequestPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [clientProfile, setClientProfile] = useState<any>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  
  // Event Schedule State
  const [eventDate, setEventDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [days, setDays] = useState(0)
  
  // Event Specifics
  const [eventType, setEventType] = useState<'B2B' | 'B2C'>('B2C')
  const [clientGst, setClientGst] = useState('')
  
  // POC Data
  const [sameAsClient, setSameAsClient] = useState(true)
  const [pocName, setPocName] = useState('')
  const [pocMobile, setPocMobile] = useState('')
  const [pocEmail, setPocEmail] = useState('')

  // Venue Data
  const [city, setCity] = useState('')
  const [state, setStateName] = useState('')
  const [venueName, setVenueName] = useState('')
  const [venueAddress, setVenueAddress] = useState('')
  const [venueZipcode, setVenueZipcode] = useState('')
  const [googleMapsLink, setGoogleMapsLink] = useState('')

  useEffect(() => {
    async function init() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        router.push('/portal/login')
        return
      }

      const { data: clientData } = await supabase
        .from('clients')
        .select('*')
        .eq('auth_user_id', session.user.id)
        .single()
      
      if (clientData) {
        setClientProfile(clientData)
        // Set event type based on GST presence
        setEventType(clientData.gst_number ? 'B2B' : 'B2C')
        if (clientData.gst_number) setClientGst(clientData.gst_number)
      }
      setLoading(false)
    }
    init()
  }, [router])

  // Auto-fill POC
  useEffect(() => {
    if (sameAsClient && clientProfile) {
      setPocName(clientProfile.contact_person || '')
      setPocMobile(clientProfile.mobile || '')
      setPocEmail(clientProfile.email || '')
    }
  }, [sameAsClient, clientProfile])

  // Date Calc
  useEffect(() => {
    if (eventDate && endDate) {
      const s = new Date(eventDate); const e = new Date(endDate)
      const diff = Math.ceil((e.getTime() - s.getTime()) / (1000 * 3600 * 24)) + 1
      setDays(diff > 0 ? diff : 0)
    }
  }, [eventDate, endDate])

  // Map Handler
  const handleMapSelect = (loc: VenueLocation) => {
    setVenueAddress(loc.display_name)
    setErrorMessage(null)

    const possibleState = loc.address.state || loc.address.region || ''
    const possibleCity = loc.address.city || loc.address.town || loc.address.village || loc.address.county || ''
    const possibleZip = loc.address.postcode || ''

    if (possibleZip) setVenueZipcode(possibleZip)

    // Try to match State loosely
    const stateMatch = Object.keys(INDIAN_STATES).find(s => s.toLowerCase() === possibleState.toLowerCase())
    if (stateMatch) {
      setStateName(stateMatch)
      // Try to match City within that state
      const cityMatch = INDIAN_STATES[stateMatch].find(c => c.toLowerCase() === possibleCity.toLowerCase())
      if (cityMatch) setCity(cityMatch)
      else setCity('') // Reset if exact match not found, user must select
    } else {
      // Reset if state not found in our list
      setStateName('')
      setCity('')
    }

    if (loc.address.amenity || loc.address.building) {
      setVenueName(loc.address.amenity || loc.address.building || '')
    }
    // Generate Google Maps link
    setGoogleMapsLink(venueLink(loc))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!clientProfile?.id) {
      setErrorMessage("Client profile data is missing. Please try logging out and logging back in.")
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    // Validation
    if (!eventDate || !city || !state || !pocName || !pocMobile || !pocEmail) {
      setErrorMessage("Please fill in all required fields (Start Date, City, State, and POC Details).")
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    if (eventType === 'B2B' && clientGst.length !== 15) {
      setErrorMessage("GSTIN must be exactly 15 characters.")
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    setSubmitting(true)

    // Optional: Update client profile with GST if it was provided
    if (eventType === 'B2B' && clientGst && clientGst !== clientProfile.gst_number) {
      try {
        await mustSave(supabase.from('clients').update({ gst_number: clientGst }).eq('id', clientProfile.id).select('id'))
        setClientProfile({ ...clientProfile, gst_number: clientGst })
      } catch (e) {
        setSubmitting(false)
        setErrorMessage("Your GST number could not be saved: " + errorText(e))
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
    }

    const newEvent = {
      event_code: buildEventCode(state, eventDate, clientProfile.entity_name || clientProfile.contact_person || 'CLIENT'),
      event_date: eventDate,
      end_date: endDate || eventDate,
      pax_count: 0, // the client gives the guests for each meal with the menu
      event_type: eventType,
      city: city,
      state: state,
      venue_name: venueName,
      venue_address: venueAddress,
      venue_zipcode: venueZipcode,
      google_maps_link: googleMapsLink,
      poc_name: pocName,
      poc_mobile: pocMobile,
      poc_email: pocEmail
    }

    try {
      const { event } = await portalRequest<{ event: { id: string } }>('/api/portal/events', 'POST', newEvent)
      // Redirect to the Menu Selection step
      router.push(`/client-menu/${event.id}`)
    } catch (e) {
      setSubmitting(false)
      setErrorMessage("Error creating request: " + errorText(e))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  if (loading) return <div className="min-h-dvh bg-ground flex items-center justify-center font-semibold text-gray-500">Loading...</div>

  const inputClass = `${field} w-full disabled:bg-gray-50`
  const labelClass = "block text-sm font-medium text-gray-600 mb-1"

  return (
    <div className="min-h-dvh bg-ground font-sans pb-20">
      <header className="bg-night text-white">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/portal/dashboard" className="flex items-center gap-2 h-11 text-[#cfe0d6] hover:text-white font-medium">
              <ArrowLeft size={20} /> Your events
            </Link>
          </div>
          <div className="font-semibold text-lg">New event</div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 mt-8">
        <div className="bg-white rounded-[14px]">

          <div className="p-5 sm:p-8">
            {errorMessage && (
              <div className="mb-8 bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl flex items-start gap-4 ">
                <div>
                  <h4 className="font-semibold mb-0.5">Please check this</h4>
                  <p className="text-sm font-semibold opacity-90">{errorMessage}</p>
                </div>
                <button onClick={() => setErrorMessage(null)} className="ml-auto hover:bg-red-100 rounded-lg p-1">✕</button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-10">
              
              {/* 1. Schedule & Basics */}
              <div className="space-y-4">
                <h3 className="font-semibold text-lg">When is it?</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>First day</label>
                    <input type="date" required value={eventDate} onChange={e => { setEventDate(e.target.value); if (!endDate) setEndDate(e.target.value); }} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass}>Last day</label>
                    <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} min={eventDate} className={inputClass} />
                  </div>
                </div>
                
                {days > 0 && <div className="bg-gray-50 p-3 rounded-xl flex justify-between items-center border border-gray-200">
                  <span className="text-sm text-gray-500 ">Duration</span>
                  <span className="text-lg font-bold text-gray-800">{days} {days === 1 ? 'day' : 'days'}</span>
                </div>}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="md:col-span-2">
                    <label className={labelClass}>Is it for a company?</label>
                    <select value={eventType} onChange={e => setEventType(e.target.value as any)} className={inputClass}>
                      <option value="B2C">Personal</option>
                      <option value="B2B">Company</option>
                    </select>
                  </div>
                  {eventType === 'B2B' && (
                    <div className="md:col-span-2">
                      <label className={labelClass}>GSTIN {clientGst.length > 0 && `(${clientGst.length}/15)`}</label>
                      <input 
                        type="text" 
                        required 
                        value={clientGst} 
                        onChange={e => {
                          const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)
                          setClientGst(val)
                        }} 
                        className={inputClass} 
                        placeholder="e.g. 29AAAAA0000A1Z5"
                        maxLength={15}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Who should we call at the venue? */}
              <div className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-x-4">
                  <h3 className="font-semibold text-lg">Who should we call at the venue?</h3>
                  <label className="flex items-center gap-2 max-lg:min-h-11 cursor-pointer select-none ">
                    <input type="checkbox" className="w-4 h-4 accent-leaf-700" checked={sameAsClient} onChange={e => setSameAsClient(e.target.checked)} />
                    <span className="text-xs font-semibold text-gray-700">Same as my account</span>
                  </label>
                </div>
                
                <div className={`space-y-4 ${sameAsClient ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
                  <div><label className={labelClass}>Name</label><input className={inputClass} value={pocName} onChange={e => setPocName(e.target.value)} required={!sameAsClient} /></div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div><label className={labelClass}>Mobile</label><input inputMode="tel" className={inputClass} value={pocMobile} onChange={e => setPocMobile(e.target.value)} required={!sameAsClient} /></div>
                    <div><label className={labelClass}>Email</label><input inputMode="email" autoCapitalize="none" className={inputClass} value={pocEmail} onChange={e => setPocEmail(e.target.value)} required={!sameAsClient} /></div>
                  </div>
                </div>
              </div>

              {/* Where is it? */}
              <div className="space-y-4">
                <h3 className="font-semibold text-lg">Where is it?</h3>
                
                <div className="mb-6">
                  <div className="flex justify-between items-end mb-2">
                    <label className={`${labelClass} !mb-0`}>Google Maps link</label>
                    <a href="https://www.google.com/maps" target="_blank" rel="noopener noreferrer" className="taplink text-xs font-semibold text-leaf-600 hover:underline flex items-center gap-1">
                      Find it on Google Maps
                    </a>
                  </div>
                  <input inputMode="url"
                    className={`${inputClass} text-leaf-700`}
                    value={googleMapsLink}
                    onChange={e => {
                      const val = e.target.value
                      setGoogleMapsLink(val)
                      // Smart Auto-fill
                      try {
                        const normalizedUrl = decodeURIComponent(val).toLowerCase()
                        let foundState = ''
                        let foundCity = ''
                        const states = Object.keys(INDIAN_STATES)
                        for (const s of states) {
                          if (normalizedUrl.includes(s.toLowerCase())) {
                            foundState = s; break;
                          }
                        }
                        if (foundState) {
                          for (const c of INDIAN_STATES[foundState]) {
                            if (normalizedUrl.includes(c.toLowerCase())) { foundCity = c; break; }
                          }
                        } else {
                          for (const s of states) {
                            for (const c of INDIAN_STATES[s]) {
                              if (normalizedUrl.includes(c.toLowerCase())) { foundCity = c; foundState = s; break; }
                            }
                            if (foundCity) break;
                          }
                        }
                        if (foundState) setStateName(foundState)
                        if (foundCity) setCity(foundCity)
                      } catch (err) {}
                    }}
                    placeholder="Paste the link here"
                  />
                  <p className="text-xs text-gray-500 mt-1 font-semibold">A full link fills in the state and city for you.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>State</label>
                    <select required className={inputClass} value={state} onChange={e => { setStateName(e.target.value); setCity(''); }}>
                      <option value="">Choose a state</option>
                      {Object.keys(INDIAN_STATES).map(s => (<option key={s} value={s}>{s}</option>))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>City</label>
                    <select required className={inputClass} value={city} onChange={e => setCity(e.target.value)} disabled={!state}>
                      <option value="">Choose a city</option>
                      {state && INDIAN_STATES[state]?.map(c => (<option key={c} value={c}>{c}</option>))}
                    </select>
                  </div>
                </div>

                <div className="mb-6 flex items-center gap-4 py-4">
                  <div className="h-px bg-gray-200 flex-1"></div>
                  <span className="text-sm text-gray-500 whitespace-nowrap">or choose on the map</span>
                  <div className="h-px bg-gray-200 flex-1"></div>
                </div>

                <div className="z-0 border border-gray-300 rounded-xl overflow-hidden shadow-inner">
                  <EventMap onLocationSelect={handleMapSelect} />
                </div>

                <div className="space-y-4 pt-4">
                  <div><label className={labelClass}>Venue name</label><input className={inputClass} value={venueName} onChange={e => setVenueName(e.target.value)} placeholder="e.g. Shangri-La Hotel" /></div>
                  <div><label className={labelClass}>Venue address</label><textarea className={`${inputClass} !h-24 py-2`} value={venueAddress} onChange={e => setVenueAddress(e.target.value)} /></div>
                  <div><label className={labelClass}>PIN code</label><input inputMode="numeric" type="text" className={inputClass} value={venueZipcode} onChange={e => setVenueZipcode(e.target.value)} placeholder="e.g. 560001" /></div>
                </div>
              </div>

              <div className="pt-6 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-gray-500">Next, you choose the menu.</span>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`${btn.primary} h-12 px-6 text-base max-sm:w-full`}
                >
                  {submitting ? 'Saving…' : 'Choose the menu'}
                </button>
              </div>
              
            </form>
          </div>
        </div>
      </main>
    </div>
  )
}
