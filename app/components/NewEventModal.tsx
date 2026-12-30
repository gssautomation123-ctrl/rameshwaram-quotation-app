'use client'
import { btn, field } from './ui'
import { venueLink, type VenueLocation } from '@/app/lib/venueLocation'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { Client } from '@/app/types'
import { INDIAN_STATES, buildEventCode } from '@/app/lib/locations'
import { isMenuCutoffReached, todayInIndia } from '@/app/lib/menuRules'
import { splitEmails } from '@/app/lib/email'
import dynamic from 'next/dynamic'

// Load map dynamically
const EventMap = dynamic(() => import('./EventMap'), {
  ssr: false,
  loading: () => <div className="h-64 bg-gray-200 rounded flex items-center justify-center text-ink font-semibold">Loading Map...</div>
})

export default function NewEventModal({ onClose, onSuccess }: { onClose: () => void, onSuccess: () => void }) {
  const [loading, setLoading] = useState(false)
  const [clients, setClients] = useState<Client[]>([])

  // Search & Selection State
  const [clientSearchTerm, setClientSearchTerm] = useState('')
  const [showClientDropdown, setShowClientDropdown] = useState(false)
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null)
  const [isNewClientMode, setIsNewClientMode] = useState(false)

  // Form Data
  const [clientName, setClientName] = useState('')
  const [clientGst, setClientGst] = useState('')
  const [clientContact, setClientContact] = useState('')
  const [clientMobile, setClientMobile] = useState('')
  const [clientEmail, setClientEmail] = useState('')

  const [sameAsClient, setSameAsClient] = useState(true)
  const [pocName, setPocName] = useState('')
  const [pocMobile, setPocMobile] = useState('')
  const [pocEmail, setPocEmail] = useState('')

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [days, setDays] = useState(0)

  const [venueName, setVenueName] = useState('')
  const [fullAddress, setFullAddress] = useState('')
  const [city, setCity] = useState('')
  const [state, setState] = useState('')
  const [googleMapsLink, setGoogleMapsLink] = useState('')
  const [venueZipcode, setVenueZipcode] = useState('')

  // New Fields
  const [eventType, setEventType] = useState<'B2B' | 'B2C'>('B2C') // Default B2C

  // Validation State
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // On a phone the message is far above the Create button, so bring it into view
  const errorBox = useRef<HTMLDivElement>(null)
  useEffect(() => { if (errorMessage) errorBox.current?.scrollIntoView({ block: 'center' }) }, [errorMessage])

  useEffect(() => { fetchClients() }, [])

  async function fetchClients() {
    const { data, error } = await supabase.from('clients').select('*').order('entity_name')
    if (error) setErrorMessage("Could not load the client list: " + error.message)
    if (data) setClients(data as any)
  }

  // Handle Selection
  const handleClientSelect = (client: any) => {
    setSelectedClientId(client.id.toString())
    setClientName(client.entity_name)
    setClientGst(client.gst_number || '')
    setEventType(client.gst_number ? 'B2B' : 'B2C')
    setClientContact(client.contact_person)
    setClientMobile(client.mobile)
    setClientEmail(client.email)
    setErrorMessage(null) // clear errors

    setClientSearchTerm(client.entity_name)
    setShowClientDropdown(false)
    setIsNewClientMode(false)
  }

  const handleNewClientMode = () => {
    setSelectedClientId('NEW')
    setIsNewClientMode(true)
    setClientName(clientSearchTerm)
    setClientGst('')
    setClientContact('')
    setClientMobile('')
    setClientEmail('')
    setErrorMessage(null)
    setShowClientDropdown(false)
  }

  const clearClientSelection = () => {
    setSelectedClientId(null)
    setIsNewClientMode(false)
    setClientSearchTerm('')
    setClientName('')
    setClientGst('')
    setClientContact('')
    setClientMobile('')
    setClientEmail('')
    setErrorMessage(null)
  }

  // Auto-fill POC
  useEffect(() => {
    if (sameAsClient) {
      setPocName(clientContact)
      setPocMobile(clientMobile)
      setPocEmail(clientEmail)
    }
  }, [sameAsClient, clientContact, clientMobile, clientEmail])

  // Date Calc
  useEffect(() => {
    if (startDate && endDate) {
      const s = new Date(startDate); const e = new Date(endDate)
      const diff = Math.ceil((e.getTime() - s.getTime()) / (1000 * 3600 * 24)) + 1
      setDays(diff > 0 ? diff : 0)
    }
  }, [startDate, endDate])

  // Map Handler
  const handleMapSelect = (loc: VenueLocation) => {
    setFullAddress(loc.display_name)
    setErrorMessage(null)

    // Attempt to parse city/state from the location object directly if possible, or leave blank for manual selection
    // Given the new requirements, we'll try to map the location details to our INDIAN_STATES list if possible
    // But OpenStreetMap data might not match perfectly. For now, we'll fill what we can.

    const possibleState = loc.address.state || loc.address.region || ''
    const possibleCity = loc.address.city || loc.address.town || loc.address.village || loc.address.county || ''
    const possibleZip = loc.address.postcode || ''

    if (possibleZip) setVenueZipcode(possibleZip)

    // Try to match State loosely
    const stateMatch = Object.keys(INDIAN_STATES).find(s => s.toLowerCase() === possibleState.toLowerCase())
    if (stateMatch) {
      setState(stateMatch)
      // Try to match City within that state
      const cityMatch = INDIAN_STATES[stateMatch].find(c => c.toLowerCase() === possibleCity.toLowerCase())
      if (cityMatch) setCity(cityMatch)
      else setCity('') // Reset if exact match not found, user must select
    } else {
      // Reset if state not found in our list
      setState('')
      setCity('')
    }

    if (loc.address.amenity || loc.address.building) {
      setVenueName(loc.address.amenity || loc.address.building || '')
    }
    // Generate Google Maps link
    setGoogleMapsLink(venueLink(loc))
  }

  const handleSubmit = async () => {
    // Clear previous errors
    setErrorMessage(null)

    // Check all necessary fields (Venue name and Address removed from strict validation)
    if (!clientName || !clientEmail || !clientContact || !clientMobile || !startDate || !endDate || !city || !state || !pocName || !pocMobile || !pocEmail) {
      setErrorMessage("Please fill in all required fields (Client Name, Email, Contact, Start/Last day, City, State, and POC).")
      return
    }

    // Strict GST Validation
    if (clientGst && clientGst.trim().length !== 15) {
      setErrorMessage("GSTIN must be exactly 15 characters, or left empty.")
      return
    }

    const problem = endDate < startDate ? 'The last day cannot be before the first day.'
      : [clientEmail, pocEmail].some(list => splitEmails(list).length !== list.split(/[,;]/).filter(e => e.trim()).length || !splitEmails(list).length) ? 'Please check the email address. It should look like name@example.com.'
      : null
    if (problem) {
      setErrorMessage(problem)
      return
    }
    if (startDate < todayInIndia() && !confirm('The first day has already passed. Create this event anyway?')) return

    setLoading(true)

    let finalClientId = selectedClientId

    // If they typed a name but didn't explicitly select an existing client, treat as a new client
    if (!finalClientId || isNewClientMode || finalClientId === 'NEW') {
      const { data: newC, error } = await supabase.from('clients').insert([{
        entity_name: clientName,
        gst_number: clientGst,
        contact_person: clientContact,
        mobile: clientMobile,
        email: clientEmail,
        city: city || 'Bangalore'
      }]).select().single()

      if (error) {
        alert("Error saving new client: " + error.message);
        setLoading(false);
        return
      }
      finalClientId = newC.id
      // Remember the saved client, so pressing Create again after an error doesn't add them twice
      setSelectedClientId(newC.id)
      setIsNewClientMode(false)
    }

    const code = buildEventCode(state, startDate, clientName)

    const newEvent = {
      client_id: finalClientId,
      event_date: startDate, end_date: endDate || startDate,
      status: 'draft',
      venue_name: venueName, venue_address: fullAddress, venue_zipcode: venueZipcode, city, state,
      google_maps_link: googleMapsLink,
      event_type: eventType,
      poc_name: pocName, poc_mobile: pocMobile, poc_email: pocEmail,
      pax_count: 0,
      // A last-minute event starts unlocked, so the 2-day rule doesn't stop the client's first menu
      menu_locked: isMenuCutoffReached(startDate) ? false : null
    }

    // Event codes must be unique: a second event for the same client and date gets "-2", "-3"...
    let eventError: { code: string; message: string } | null = null
    for (let attempt = 1; attempt <= 20; attempt++) {
      const { error } = await supabase.from('events')
        .insert([{ ...newEvent, event_code: attempt === 1 ? code : `${code}-${attempt}` }])
      eventError = error
      if (error?.code !== '23505') break
    }

    setLoading(false)
    if (eventError) {
      alert("Error creating event: " + eventError.message)
    } else {
      onSuccess()
      onClose()
    }
  }

  const filteredClients = clients.filter(c =>
    c.entity_name.toLowerCase().includes(clientSearchTerm.toLowerCase())
  )

  const inputClass = `${field} w-full disabled:bg-gray-50`
  const labelClass = "block text-sm font-medium text-gray-600 mb-1"
  const sectionTitleClass = "text-[17px] font-semibold mb-3"

  return (
    <div className="sheet fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-night/50 font-sans">
      <div className="bg-white rounded-xl sm:rounded-2xl shadow-2xl w-full max-w-6xl max-h-[96dvh] overflow-hidden flex flex-col border border-gray-300">

        {/* Header */}
        <div className="bg-white px-5 py-4 border-b border-gray-200 flex justify-between items-center shrink-0">
          <div><h2 className="text-xl font-semibold">New event</h2></div>
          <button onClick={onClose} aria-label="Close" className="tap p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"><X size={20} /></button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 bg-ground relative">

          {errorMessage && (
            <div ref={errorBox} role="alert" className="mb-6 bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl flex items-start gap-4 animate-in slide-in-from-top-2 duration-300">
              <div>
                <h4 className="font-semibold mb-0.5">Please check this</h4>
                <p className="text-sm font-semibold opacity-90">{errorMessage}</p>
              </div>
              <button
                onClick={() => setErrorMessage(null)}
                className="ml-auto w-8 h-8 flex items-center justify-center rounded-lg hover:bg-red-100 transition shrink-0"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">

            {/* LEFT COLUMN */}
            <div className="lg:col-span-5 space-y-5">

              {/* 1. Client Search */}
              <div className="bg-white p-5 rounded-[14px] ">
                <h3 className={sectionTitleClass}>Client</h3>

                <div className="relative mb-4">
                  <label className={labelClass}>Find or add a client</label>
                  <div className="flex gap-2">
                    <input
                      className={inputClass}
                      placeholder="Type client name..."
                      value={clientSearchTerm}
                      onChange={e => {
                        setClientSearchTerm(e.target.value)
                        setShowClientDropdown(true)
                        if (selectedClientId) clearClientSelection()
                      }}
                      onFocus={() => setShowClientDropdown(true)}
                    />
                    {selectedClientId && (
                      <button onClick={clearClientSelection} className={btn.secondary}>Clear</button>
                    )}
                  </div>

                  {/* Search Results */}
                  {showClientDropdown && clientSearchTerm && !selectedClientId && (
                    <div className="absolute top-full left-0 right-0 bg-white border border-gray-300 rounded-xl shadow-xl max-h-60 overflow-y-auto z-50 mt-1">
                      {filteredClients.map(c => (
                        <button
                          key={c.id}
                          onClick={() => handleClientSelect(c)}
                          className="w-full text-left p-3 hover:bg-leaf-50 border-b border-gray-100 text-ink font-medium text-sm"
                        >
                          {c.entity_name}
                        </button>
                      ))}
                      <button
                        onClick={handleNewClientMode}
                        className="w-full text-left p-3 bg-leaf-50 text-leaf-800 font-semibold hover:bg-leaf-100 border-t border-leaf-200 text-sm"
                      >
                        Add “{clientSearchTerm}” as a new client
                      </button>
                    </div>
                  )}
                </div>

                <div className={`space-y-4 ${!selectedClientId ? 'opacity-50 grayscale' : 'opacity-100'}`}>
                  <div><label className={labelClass}>Client name</label><input className={inputClass} value={clientName} onChange={e => setClientName(e.target.value)} disabled={!isNewClientMode} /></div>
                  {/* Type & GST */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Type</label>
                      <select
                        className={inputClass}
                        value={eventType}
                        onChange={e => setEventType(e.target.value as 'B2B' | 'B2C')}
                      >
                        <option value="B2C">Personal</option>
                        <option value="B2B">Company</option>
                      </select>
                    </div>
                    {eventType === 'B2B' && (
                      <div>
                        <label className={labelClass}>GSTIN {clientGst.length > 0 && `(${clientGst.length}/15)`}</label>
                        <input
                          className={inputClass}
                          value={clientGst}
                          onChange={e => {
                            const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15) // Limit to 15 chars, alphanumeric
                            setClientGst(val)
                          }}
                          disabled={!isNewClientMode && selectedClientId !== 'NEW' && selectedClientId !== null}
                          placeholder="e.g. 29AAAAA0000A1Z5"
                          maxLength={15}
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><label className={labelClass}>Contact person</label><input className={inputClass} value={clientContact} onChange={e => setClientContact(e.target.value)} disabled={!isNewClientMode && selectedClientId !== 'NEW'} /></div>
                    <div><label className={labelClass}>Mobile</label><input inputMode="tel" className={inputClass} value={clientMobile} onChange={e => setClientMobile(e.target.value)} disabled={!isNewClientMode && selectedClientId !== 'NEW'} /></div>
                  </div>
                  <div><label className={labelClass}>Email (use commas for more than one)</label><input inputMode="email" autoCapitalize="none" className={inputClass} value={clientEmail} onChange={e => setClientEmail(e.target.value)} disabled={!isNewClientMode && selectedClientId !== 'NEW'} /></div>
                </div>
              </div>

              {/* 2. Schedule */}
              <div className="bg-white p-5 rounded-[14px] ">
                <h3 className={sectionTitleClass}>Dates</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className={labelClass}>First day</label><input type="date" className={inputClass} value={startDate} onChange={e => { setStartDate(e.target.value); if (!endDate) setEndDate(e.target.value) }} /></div>
                  <div><label className={labelClass}>Last day</label><input type="date" className={inputClass} value={endDate} onChange={e => setEndDate(e.target.value)} min={startDate} /></div>
                </div>
                {startDate >= todayInIndia() && isMenuCutoffReached(startDate) && <p className="mt-3 text-sm text-gray-600">This event is 2 days away or less. The client can still choose the menu, once.</p>}
                {days > 0 && <div className="mt-4 bg-gray-100 p-3 rounded flex justify-between items-center border border-gray-300">
                  <span className="text-xs font-semibold text-ink ">Duration</span>
                  <span className="text-lg font-bold text-ink">{days} {days === 1 ? 'day' : 'days'}</span>
                </div>}
              </div>

              {/* 3. POC */}
              <div className="bg-white p-5 rounded-[14px] ">
                <div className="flex justify-between items-center mb-4 border-b border-gray-200 pb-2">
                  <h3 className={`${sectionTitleClass} !mb-0`}>Contact at the venue</h3>
                  <label className="flex items-center gap-2 max-lg:min-h-11 cursor-pointer select-none">
                    <input type="checkbox" className="w-4 h-4 accent-leaf-700" checked={sameAsClient} onChange={e => setSameAsClient(e.target.checked)} />
                    <span className="text-xs font-semibold text-ink">Same as the client</span>
                  </label>
                </div>

                <div className={`space-y-4 ${sameAsClient ? 'opacity-40 pointer-events-none' : 'opacity-100'}`}>
                  <div><label className={labelClass}>Name</label><input className={inputClass} value={pocName} onChange={e => setPocName(e.target.value)} /></div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><label className={labelClass}>Mobile</label><input inputMode="tel" className={inputClass} value={pocMobile} onChange={e => setPocMobile(e.target.value)} /></div>
                    <div><label className={labelClass}>Email</label><input inputMode="email" autoCapitalize="none" className={inputClass} value={pocEmail} onChange={e => setPocEmail(e.target.value)} /></div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <div className="lg:col-span-7 flex flex-col h-full">
              <div className="bg-white p-5 rounded-[14px] flex flex-col h-full">
                <h3 className={`${sectionTitleClass} mb-4`}>Venue</h3>

                {/* Google Maps link - NOW FIRST */}
                <div className="mb-6">
                  <div className="flex justify-between items-end mb-1">
                    <label className={`${labelClass} !mb-0`}>Google Maps link</label>
                    <a href="https://www.google.com/maps" target="_blank" rel="noopener noreferrer" className="taplink text-xs font-semibold text-leaf-600 hover:underline flex items-center gap-1">
                      Find it on Google Maps
                    </a>
                  </div>
                  <div className="flex gap-2">
                    <input inputMode="url"
                      className={`${inputClass} text-leaf-700`}
                      value={googleMapsLink}
                      onChange={e => {
                        const val = e.target.value
                        setGoogleMapsLink(val)

                        // Smart Auto-fill logic
                        try {
                          // Normalize URL for easier searching (decode + lowercase)
                          const normalizedUrl = decodeURIComponent(val).toLowerCase()

                          let foundState = ''
                          let foundCity = ''

                          // 1. Search for State
                          const states = Object.keys(INDIAN_STATES)
                          for (const s of states) {
                            if (normalizedUrl.includes(s.toLowerCase())) {
                              foundState = s;
                              break;
                            }
                          }

                          // 2. Search for City (prefer within found State, otherwise global search)
                          if (foundState) {
                            const cities = INDIAN_STATES[foundState]
                            for (const c of cities) {
                              if (normalizedUrl.includes(c.toLowerCase())) {
                                foundCity = c;
                                break;
                              }
                            }
                          } else {
                            // Global city search if state not found explicitly
                            for (const s of states) {
                              for (const c of INDIAN_STATES[s]) {
                                if (normalizedUrl.includes(c.toLowerCase())) {
                                  foundCity = c;
                                  foundState = s; // Infer state from city
                                  break;
                                }
                              }
                              if (foundCity) break;
                            }
                          }

                          if (foundState) setState(foundState)
                          if (foundCity) setCity(foundCity)

                        } catch (err) {
                          console.log("Could not auto-fill location", err)
                        }
                      }}
                      placeholder="Paste the link here"
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-1 font-semibold">A full link fills in the state and city for you.</p>
                </div>

                {/* City & State - Dropdowns */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                  <div>
                    <label className={labelClass}>State</label>
                    <select
                      className={inputClass}
                      value={state}
                      onChange={e => {
                        setState(e.target.value)
                        setCity('') // Reset city when state changes
                      }}
                    >
                      <option value="">Choose a state</option>
                      {Object.keys(INDIAN_STATES).map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>City</label>
                    <select
                      className={inputClass}
                      value={city}
                      onChange={e => setCity(e.target.value)}
                      disabled={!state}
                    >
                      <option value="">Choose a city</option>
                      {state && INDIAN_STATES[state]?.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>PIN code</label>
                    <input inputMode="numeric" type="text" className={inputClass} value={venueZipcode} onChange={e => setVenueZipcode(e.target.value)} placeholder="e.g. 560001" />
                  </div>
                </div>

                <div className="mb-6 flex items-center gap-4">
                  <div className="h-px bg-gray-200 flex-1"></div>
                  <span className="text-sm text-gray-500 whitespace-nowrap">or choose on the map</span>
                  <div className="h-px bg-gray-200 flex-1"></div>
                </div>

                <div className="mb-6 z-0 border border-gray-300 rounded overflow-hidden">
                  <EventMap onLocationSelect={handleMapSelect} />
                </div>

                <div className="space-y-4 mt-auto">
                  <div><label className={labelClass}>Venue name</label><input className={inputClass} value={venueName} onChange={e => setVenueName(e.target.value)} placeholder="e.g. Shangri-La Hotel" /></div>
                  <div><label className={labelClass}>Venue address</label><textarea className={`${inputClass} !h-24 py-2`} value={fullAddress} onChange={e => setFullAddress(e.target.value)} /></div>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* Footer */}
        <div className="p-3 sm:p-4 lg:p-6 border-t border-gray-200 bg-white shrink-0 flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 z-10">
          <button onClick={onClose} className={btn.secondary}>Cancel</button>
          <button onClick={handleSubmit} disabled={loading} className={btn.primary}>
            {loading ? 'Creating…' : 'Create event'}
          </button>
        </div>
      </div>
    </div>
  )
}