'use client'
import { useEffect, useRef, useState } from 'react'
import { venueLink, type VenueLocation } from '@/app/lib/venueLocation'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/app/lib/supabase'
import { getActivityLogs, getCurrentActorName, LogEntry } from '@/app/lib/audit'
import {
    saveQuotationVersion,
    getQuotationVersions,
    restoreQuotationVersion,
    QuotationVersion,
    QuotationSnapshot
} from '@/app/lib/versions'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, BorderStyle, WidthType, AlignmentType, ImageRun, TableLayoutType } from 'docx'
import { isEventClosed, isQuoteLockedForStaff } from '@/app/lib/eventStatus'
import { getEventDays, getMenuLock, isRealDate, MENU_LOCK_TEXT, withEventDay } from '@/app/lib/menuRules'
import { readExtensionCharge, savedAnnexureRows, usualAnnexureRows, type AnnexureCRow } from '@/app/lib/annexure'
import { ArrowLeft, ArrowUp, ArrowDown, Check, FileText, Link2, LockOpen, Plus, RefreshCw, Save, Send, X } from 'lucide-react'
import { btn, field, tab, getProgress, Flower, nice, dateRange, rupees, toast } from '@/app/components/ui'
import { portalRequest } from '@/app/lib/portalApi'
import { mustSave, recordActivity, errorText, createSaveQueue } from '@/app/lib/saveCheck'

// Load map dynamically
const EventMap = dynamic(() => import('../../components/EventMap'), {
    ssr: false,
    loading: () => <div className="h-64 bg-gray-200 animate-pulse rounded flex items-center justify-center text-black font-bold">Loading Map...</div>
})

// Every amount is a whole number of rupees, so the lines always add up to the total
const lineTotal = (item: { pax?: number; price_per_plate?: number }) => Math.round((item.pax || 0) * (item.price_per_plate || 0))
const quoteTotals = (items: { pax?: number; price_per_plate?: number }[]) => {
    const grandTotal = items.reduce((sum, item) => sum + lineTotal(item), 0)
    const gst = Math.round(grandTotal * 0.18)
    return { grandTotal, gst, finalAmount: grandTotal + gst }
}

const BANK_LABELS: Record<string, string> = { "A/c Holder's Name": 'Account name', 'Bank Name': 'Bank', 'A/c No': 'Account number', 'IFS Code': 'IFSC code', Branch: 'Branch' }

// The letters built into a PDF have no rupee sign
const pdfText = (text: string) => text.replace(/₹\s*/g, 'Rs. ').replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')

export default function QuotationPage() {
    const { id } = useParams()
    const router = useRouter()
    const searchParams = useSearchParams()
    const [event, setEvent] = useState<any>(null)
    const [selections, setSelections] = useState<any[]>([])
    const [loading, setLoading] = useState(true)
    const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'quote')
    const [appSettings, setAppSettings] = useState<any>(null)
    const isClientPreview = searchParams.get('client_preview') === 'true'

    // --- LOCK & EDIT WORKFLOW STATE ---
    const [isQuoteLocked, setIsQuoteLocked] = useState(false)
    const [isEmailing, setIsEmailing] = useState(false)
    const [isEventConcluded, setIsEventConcluded] = useState(false)
    const [showEditReasonModal, setShowEditReasonModal] = useState(false)
    const [editReason, setEditReason] = useState('')

    // --- VERSIONS & REVISION WORKFLOW STATE ---
    const [versions, setVersions] = useState<QuotationVersion[]>([])
    const [eventAuditLogs, setEventAuditLogs] = useState<LogEntry[]>([])
    const [showSaveRevisionModal, setShowSaveRevisionModal] = useState(false)
    const [revisionActorName, setRevisionActorName] = useState('')
    const [revisionReason, setRevisionReason] = useState('')
    const [selectedVersionForView, setSelectedVersionForView] = useState<QuotationVersion | null>(null)
    const [selectedVersionForRestore, setSelectedVersionForRestore] = useState<QuotationVersion | null>(null)
    const [rollbackReason, setRollbackReason] = useState('')
    const [isRestoring, setIsRestoring] = useState(false)

    // --- EDITING STATE ---
    const [saving, setSaving] = useState(false)
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
    const queueSave = useRef(createSaveQueue())

    // Clients only look. Staff can change things until the quote is sent or the event is over.
    const canEdit = !isClientPreview && !isQuoteLocked && !isEventConcluded

    // Schedule
    const [startDate, setStartDate] = useState('')
    const [endDate, setEndDate] = useState('')
    const [days, setDays] = useState(0)

    // Details
    const [eventType, setEventType] = useState<'B2B' | 'B2C'>('B2C')
    const [eventSize, setEventSize] = useState<'Small' | 'Large'>('Small')

    // Venue
    const [venueName, setVenueName] = useState('')
    const [fullAddress, setFullAddress] = useState('')
    const [city, setCity] = useState('')
    const [state, setState] = useState('')
    const [venueZipcode, setVenueZipcode] = useState('')
    const [googleMapsLink, setGoogleMapsLink] = useState('')

    // POC
    const [pocName, setPocName] = useState('')
    const [pocMobile, setPocMobile] = useState('')
    const [pocEmail, setPocEmail] = useState('')

    // Client
    const [clientId, setClientId] = useState('')
    const [clientName, setClientName] = useState('')
    const [clientGst, setClientGst] = useState('')
    const [clientContact, setClientContact] = useState('')
    const [clientMobile, setClientMobile] = useState('')
    const [clientEmail, setClientEmail] = useState('')
    const [clientAddress, setClientAddress] = useState('')
    const [clientCity, setClientCity] = useState('')
    const [clientState, setClientState] = useState('')

    // Helper for Currency
    const fmt = (n: number) => n.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

    // Map for Item -> Station Name
    const [itemStationMap, setItemStationMap] = useState<Record<string, string>>({})

    // --- TERMS AND CONDITIONS STATE ---
    const defaultTerms = [
        { id: 't1', text: "Extra 18% GST is Applicable", selected: true },
        { id: 't2', text: "50% Advance Payment on Order Confirmation.", selected: true },
        { id: 't3', text: "Transportation charges extra as per actual", selected: true },
        { id: 't4', text: "Staff Travel & Accommodation for staff should be provided by client if booked by us need to be reimbursed.", selected: true },
        { id: 't5', text: "Tables & Chafing dish should be arranged by client", selected: true },
        { id: 't6', text: "Extra Pax will be charged as per above pricing", selected: true },
        { id: 't7', text: "Service Time 3:30 Hrs Extra Hour Services is Applicable", selected: true }
    ]
    const [terms, setTerms] = useState<{ id: string, text: string, selected: boolean }[]>([])

    // Annexure C state
    const [includeAnnexureC, setIncludeAnnexureC] = useState<boolean>(true)
    const [annexureCRows, setAnnexureCRows] = useState<AnnexureCRow[]>([])
    const extensionCharge = readExtensionCharge(appSettings)

    useEffect(() => {
        if (!id) {
            console.error("ID is missing from useParams!")
            return
        }
        fetchData()
    }, [id, isClientPreview])

    // Date Calc
    useEffect(() => {
        if (startDate && endDate) {
            const s = new Date(startDate); const e = new Date(endDate)
            const diff = Math.ceil((e.getTime() - s.getTime()) / (1000 * 3600 * 24)) + 1
            setDays(diff > 0 ? diff : 0)
        }
    }, [startDate, endDate])

    // --- UNSAVED CHANGES GUARD ---
    useEffect(() => {
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (hasUnsavedChanges) {
                e.preventDefault()
                e.returnValue = '' // Required for Chrome to show prompt
            }
        }
        window.addEventListener('beforeunload', handleBeforeUnload)
        return () => window.removeEventListener('beforeunload', handleBeforeUnload)
    }, [hasUnsavedChanges])

    async function fetchData() {
        try {
            // Auth & Security Check
            const { data: { session } } = await supabase.auth.getSession()
            if (!session) {
                router.push('/login')
                return
            }

            const { data: clientUser } = await supabase.from('clients').select('id').eq('auth_user_id', session.user.id).maybeSingle()

            // Clients always get the read-only view, and only through the server
            if (clientUser && !isClientPreview) {
                router.replace(`/quotation/${id}?client_preview=true`)
                return
            }
            if (!clientUser) {
                const { data: staff } = await supabase.from('profiles').select('permissions').eq('id', session.user.id).maybeSingle()
                if (staff?.permissions?.quotations !== true) {
                    alert('Your login cannot open quotations. An admin can allow it in Settings, under People.')
                    router.replace('/')
                    return
                }
            }
            let portalQuote: any = null
            if (clientUser) {
                try {
                    portalQuote = await portalRequest(`/api/portal/events/${id}`)
                } catch (e) {
                    alert("This quotation cannot be opened: " + errorText(e))
                    router.replace('/portal/dashboard')
                    return
                }
            }

            // 1. Fetch Event & Global Settings
            const { data: eventData, error: eventError } = portalQuote
                ? { data: portalQuote.event, error: null }
                : await supabase.from('events').select(`*, clients(*)`).eq('id', id).single()
            const { data: settingsData, error: settingsError } = portalQuote
                ? { data: portalQuote.settings, error: null }
                : await supabase.from('app_settings').select('*').single()

            // Without the settings the bank details and the usual charge would be left out
            if (settingsError && settingsError.code !== 'PGRST116') {
                console.error("Error fetching settings:", settingsError)
                alert("The cafe settings could not be loaded. Please reload this page before you change or send the quotation.")
                setLoading(false)
                return
            }
            if (settingsData) {
                setAppSettings(settingsData)
            }

            if (eventError) {
                console.error("Error fetching event:", eventError)
                if (eventError.code !== 'PGRST116') alert("The quotation could not be loaded: " + eventError.message)
                setLoading(false)
                return
            }

            if (eventData) {
                setEvent(eventData)

                // Populate State
                setStartDate(eventData.event_date || '')
                setEndDate(eventData.end_date || eventData.event_date || '')
                setEventType(eventData.event_type || 'B2C')
                setEventSize(eventData.event_size || 'Small')

                setVenueName(eventData.venue_name || '')
                setFullAddress(eventData.venue_address || '')
                setCity(eventData.city || '')
                setState(eventData.state || '')
                setVenueZipcode(eventData.venue_zipcode || '')
                setGoogleMapsLink(eventData.google_maps_link || '')

                setPocName(eventData.poc_name || '')
                setPocMobile(eventData.poc_mobile || '')
                setPocEmail(eventData.poc_email || '')

                // Lock States
                const closed = isEventClosed(eventData)
                setIsEventConcluded(closed)
                setIsQuoteLocked(closed || isQuoteLockedForStaff(eventData))

                // Init terms state gracefully from DB or Defaults
                if (eventData.terms_and_conditions && Array.isArray(eventData.terms_and_conditions)) {
                    setTerms(eventData.terms_and_conditions)
                } else {
                    setTerms(defaultTerms)
                }

                // Init Annexure C gracefully from DB or Defaults
                setIncludeAnnexureC(eventData.annexure_c?.enabled !== false)
                setAnnexureCRows(savedAnnexureRows(eventData.annexure_c) ?? usualAnnexureRows(readExtensionCharge(settingsData)))

                // Populate Client State
                if (eventData.clients) {
                    setClientId(eventData.clients.id)
                    setClientName(eventData.clients.entity_name || '')
                    setClientGst(eventData.clients.gst_number || '')
                    setClientContact(eventData.clients.contact_person || '')
                    setClientMobile(eventData.clients.mobile || '')
                    setClientEmail(eventData.clients.email || '')
                    setClientAddress(eventData.clients.address || '')
                    setClientCity(eventData.clients.city || '')
                    setClientState(eventData.clients.state || '')
                }
            }

            // 2. Fetch Menu Selections (Ordered by Title/Day)
            const { data: menuData, error: menuError } = portalQuote
                ? { data: portalQuote.selections, error: null }
                : await supabase.from('menu_selections').select('*').eq('event_id', id).order('category_title', { ascending: true })
            if (menuError) throw new Error(menuError.message)
            if (menuData) {
                // Parse the JSON items back to array
                const parsed = menuData.map((m: any) => ({
                    ...m,
                    selected_items: typeof m.selected_items === 'string' ? JSON.parse(m.selected_items) : m.selected_items
                }))

                // Custom Sort: By Day, then chronological meal time, then alphabetical
                const mealOrder = ['breakfast', 'brunch', 'lunch', 'high-tea', 'high tea', 'snacks', 'dinner', 'supper', 'midnight']
                const getMealIndex = (title: string) => {
                    const lower = title.toLowerCase()
                    const index = mealOrder.findIndex(meal => lower.includes(meal))
                    return index === -1 ? 999 : index
                }

                parsed.sort((a: any, b: any) => {
                    // 1. Manual User Order Index (if set)
                    if (a.order_index || b.order_index) {
                        return (a.order_index || 0) - (b.order_index || 0)
                    }

                    // 2. Default Chronological Order
                    const dayMatchA = a.category_title.match(/Day (\d+)/i)
                    const dayMatchB = b.category_title.match(/Day (\d+)/i)
                    if (dayMatchA && dayMatchB) {
                        const dayA = parseInt(dayMatchA[1])
                        const dayB = parseInt(dayMatchB[1])
                        if (dayA !== dayB) return dayA - dayB
                    }
                    const indexA = getMealIndex(a.category_title)
                    const indexB = getMealIndex(b.category_title)
                    if (indexA !== indexB) return indexA - indexB
                    return a.category_title.localeCompare(b.category_title)
                })

                setSelections(parsed)
            }

            // 3. Fetch Stations and Items for Grouping
            if (portalQuote) {
                setItemStationMap(portalQuote.itemStations || {})
                setLoading(false)
                return true
            }
            const { data: stationsData } = await supabase.from('menu_stations').select('id, name')
            const { data: itemsData } = await supabase.from('menu_items').select('name, station_id')
            if (stationsData && itemsData) {
                const map: Record<string, string> = {}
                itemsData.forEach((item: any) => {
                    const st = stationsData.find((s: any) => s.id === item.station_id)
                    map[item.name] = st ? st.name : 'OTHER'
                })
                setItemStationMap(map)
            }

            // A client preview only shows the quote, so it never records a version
            if (isClientPreview) {
                setLoading(false)
                return true
            }

            // 4. Fetch Versions & seed initial version if empty
            let vers: QuotationVersion[]
            try {
                vers = await getQuotationVersions(id as string)
            } catch (e) {
                console.error(e)
                alert(errorText(e) + "\n\nThe quotation itself is loaded.")
                setLoading(false)
                return true
            }
            if (vers.length === 0 && eventData) {
                const initialSnap: QuotationSnapshot = {
                    event: {
                        startDate: eventData.event_date || '',
                        endDate: eventData.end_date || eventData.event_date || '',
                        eventType: eventData.event_type || 'B2C',
                        eventSize: eventData.event_size || 'Small',
                        venueName: eventData.venue_name || '',
                        fullAddress: eventData.venue_address || '',
                        city: eventData.city || '',
                        state: eventData.state || '',
                        venueZipcode: eventData.venue_zipcode || '',
                        googleMapsLink: eventData.google_maps_link || '',
                        pocName: eventData.poc_name || '',
                        pocMobile: eventData.poc_mobile || '',
                        pocEmail: eventData.poc_email || '',
                    },
                    client: {
                        clientName: eventData.clients?.entity_name || '',
                        clientGst: eventData.clients?.gst_number || '',
                        clientContact: eventData.clients?.contact_person || '',
                        clientMobile: eventData.clients?.mobile || '',
                        clientEmail: eventData.clients?.email || '',
                        clientAddress: eventData.clients?.address || '',
                        clientCity: eventData.clients?.city || '',
                        clientState: eventData.clients?.state || '',
                    },
                    selections: (menuData || []).map((s: any, idx: number) => ({
                        id: s.id,
                        category_id: s.category_id,
                        category_title: s.category_title,
                        pax: s.pax || 0,
                        price_per_plate: s.price_per_plate || 0,
                        selected_items: typeof s.selected_items === 'string' ? JSON.parse(s.selected_items) : (s.selected_items || []),
                        order_index: s.order_index ?? idx + 1,
                    })),
                    terms: (eventData.terms_and_conditions && Array.isArray(eventData.terms_and_conditions))
                        ? eventData.terms_and_conditions
                        : defaultTerms,
                    financials: quoteTotals(menuData || [])
                }
                saveQuotationVersion({
                    eventId: id as string,
                    actorName: 'System',
                    reason: 'Initial quotation created',
                    snapshot: initialSnap,
                    eventCode: eventData.event_code,
                    clientName: eventData.clients?.entity_name,
                    districtState: [eventData.city, eventData.state].filter(Boolean).join(', '),
                }).then(seeded => {
                    setVersions([seeded])
                }).catch(err => console.warn('Could not auto-seed initial version:', err))
            } else {
                setVersions(vers)
            }

            // 5. Fetch Event-specific Audit Logs
            setEventAuditLogs(await getActivityLogs(200, eventData.event_code))

            setLoading(false)
            return true
        } catch (error) {
            console.error("Critical error in fetchData:", error)
            alert("Unexpected error loading quotation.")
            setLoading(false)
        }
    }

    // Helper: Build snapshot of current state
    const getCurrentSnapshot = (rows: any[]): QuotationSnapshot => {
        return {
            event: {
                startDate,
                endDate,
                eventType,
                eventSize,
                venueName,
                fullAddress,
                city,
                state,
                venueZipcode,
                googleMapsLink,
                pocName,
                pocMobile,
                pocEmail,
            },
            client: {
                clientName,
                clientGst,
                clientContact,
                clientMobile,
                clientEmail,
                clientAddress,
                clientCity,
                clientState,
            },
            selections: rows.map((s, idx) => ({
                id: s.id,
                category_id: s.category_id,
                category_title: s.category_title,
                pax: s.pax,
                price_per_plate: s.price_per_plate,
                selected_items: s.selected_items || [],
                order_index: s.order_index ?? idx + 1,
            })),
            terms: terms,
            annexure_c: {
                enabled: includeAnnexureC,
                rows: annexureCRows
            },
            financials: quoteTotals(rows)
        }
    }

    // Open Save Revision Modal
    const openSaveRevisionModal = async (defaultReason = '') => {
        const actor = await getCurrentActorName()
        setRevisionActorName(actor)
        setRevisionReason(defaultReason)
        setShowSaveRevisionModal(true)
    }

    // A new menu from the client replaces every meal, so the meals on this page are then gone
    const menuChangedElsewhere = async () => {
        const { data, error } = await supabase.from('menu_selections').select('id').eq('event_id', id)
        if (error) throw new Error(error.message)
        const ids = new Set((data || []).map((row: any) => row.id))
        return ids.size !== selections.length || selections.some(s => !ids.has(s.id))
    }

    // Commit a new Quotation Version
    const handleCommitRevision = async () => {
        if (!canEdit) return
        if (!revisionReason.trim()) {
            alert("Please enter a reason for this change/revision.")
            return
        }

        if (clientGst && clientGst !== (event?.clients?.gst_number || '') && clientGst.trim().length !== 15) {
            alert("GST Number must be exactly 15 characters, or left empty.")
            return
        }
        if (!isRealDate(startDate) || !isRealDate(endDate)) {
            alert("Please fill in the first day and the last day of the event.")
            return
        }
        if (endDate < startDate) {
            alert("The end date cannot be before the start date.")
            return
        }

        // Keep the day names of the meals in step with the event dates
        const eventDays = getEventDays({ event_date: startDate, end_date: endDate })
        const rows = selections.map(s => ({ ...s, category_title: withEventDay(s.category_title, eventDays) }))
        const lost = rows.filter(s => Number(s.category_title.match(/^Day (\d+)/)?.[1]) > days)
        if (lost.length > 0 && !confirm(`The event is now ${days} ${days === 1 ? 'day' : 'days'} long, but the quotation still has these meals:\n\n${lost.map(s => s.category_title).join('\n')}\n\nSave anyway? They stay in the quotation and in the total until the client sends a new menu, or you set their guests to 0.`)) return

        setSaving(true)
        setShowSaveRevisionModal(false)

        try {
            // 0. Someone else may have changed this event while the page was open
            await queueSave.current(async () => undefined) // let small saves finish first
            if (await menuChangedElsewhere()) {
                setSaving(false)
                alert('Nothing was saved, because the menu was changed by the client or a colleague while this page was open.\n\nPress "Load latest menu from client", then make your changes again.')
                return
            }
            const newest = (await getQuotationVersions(id as string))[0]
            if (newest && newest.versionNumber > (versions[0]?.versionNumber || 1)
                && !confirm(`${newest.actorName} saved version ${newest.versionNumber} while you had this page open ("${newest.reason}").\n\nSave yours on top? Your event details, client details and terms will replace theirs. To see their version first, press Cancel and then "Load latest menu from client".`)) {
                setSaving(false)
                return
            }

            // 1. Update Event details in Supabase
            await mustSave(supabase.from('events').update({
                event_date: startDate,
                end_date: endDate,
                event_type: eventType,
                event_size: eventSize,
                venue_name: venueName,
                venue_address: fullAddress,
                city,
                state,
                venue_zipcode: venueZipcode,
                google_maps_link: googleMapsLink,
                poc_name: pocName,
                poc_mobile: pocMobile,
                poc_email: pocEmail,
                terms_and_conditions: terms,
                annexure_c: {
                    enabled: includeAnnexureC,
                    rows: annexureCRows
                }
            }).eq('id', id).select('id'))

            // 2. Update Client in Supabase if needed
            if (clientId) {
                await mustSave(supabase.from('clients').update({
                    entity_name: clientName,
                    gst_number: clientGst,
                    contact_person: clientContact,
                    mobile: clientMobile,
                    email: clientEmail,
                    address: clientAddress,
                    city: clientCity,
                    state: clientState,
                }).eq('id', clientId).select('id'))
            }

            // 3. Save current selections to Supabase
            for (const s of rows) {
                await mustSave(supabase.from('menu_selections').update({
                    category_title: s.category_title,
                    pax: s.pax,
                    price_per_plate: s.price_per_plate,
                    selected_items: JSON.stringify(s.selected_items || []),
                    order_index: s.order_index
                }).eq('id', s.id).select('id'))
            }

            // 4. Save Version Snapshot
            const currentSnap = getCurrentSnapshot(rows)
            const districtState = [city, state].filter(Boolean).join(', ') || 'Karnataka'
            const newVer = await saveQuotationVersion({
                eventId: id as string,
                actorName: revisionActorName || 'Admin',
                reason: revisionReason,
                snapshot: currentSnap,
                eventCode: event?.event_code,
                clientName: clientName || event?.clients?.entity_name,
                districtState,
            })

            setHasUnsavedChanges(false)
            setSaving(false)
            setRevisionReason('')
            toast(`Saved as version ${newVer.versionNumber}`)
            await fetchData()
        } catch (err: any) {
            console.error("Error committing revision:", err)
            alert("The revision was not fully saved: " + err.message + "\n\nPlease try saving again.")
            setSaving(false)
        }
    }

    // Rollback / Restore to a previous version
    const handleRestoreVersion = async () => {
        if (!selectedVersionForRestore || !canEdit) return
        if (!rollbackReason.trim()) {
            alert("Please enter a reason for rolling back to this version.")
            return
        }

        setIsRestoring(true)
        try {
            const actor = await getCurrentActorName()
            const districtState = [city, state].filter(Boolean).join(', ') || 'Karnataka'
            await restoreQuotationVersion({
                eventId: id as string,
                targetVersion: selectedVersionForRestore,
                actorName: actor,
                reason: rollbackReason,
                eventCode: event?.event_code,
                districtState,
            })

            setIsRestoring(false)
            setSelectedVersionForRestore(null)
            setRollbackReason('')
            setHasUnsavedChanges(false)
            toast(`Version ${selectedVersionForRestore.versionNumber} is back in use`)
            await fetchData()
            setActiveTab('quote')
        } catch (e: any) {
            console.error("Error restoring version:", e)
            alert("Problem restoring the version: " + e.message)
            setIsRestoring(false)
            setSelectedVersionForRestore(null)
            await fetchData()
        }
    }

    // MANUAL CATEGORY ALIGNMENT (Move Up or Down)
    const handleMoveCategory = async (index: number, direction: 'up' | 'down') => {
        if (!canEdit) return
        if (direction === 'up' && index === 0) return
        if (direction === 'down' && index === selections.length - 1) return

        const newSelections = [...selections]
        const targetIndex = direction === 'up' ? index - 1 : index + 1

        // Swap array items
        const temp = newSelections[index]
        newSelections[index] = newSelections[targetIndex]
        newSelections[targetIndex] = temp

        // Re-assign exact array 1-based order_index for all items to guarantee persistence
        const sequencedSelections = newSelections.map((item, idx) => ({
            ...item,
            order_index: idx + 1
        }))

        setSelections(sequencedSelections)
        setHasUnsavedChanges(true)

        // Sync to Supabase in background
        try {
            await queueSave.current(async () => {
                for (const item of sequencedSelections) {
                    await mustSave(supabase.from('menu_selections')
                        .update({ order_index: item.order_index })
                        .eq('id', item.id)
                        .select('id'))
                }
            })
        } catch (e) {
            alert("The new order was not saved: " + errorText(e))
        }
    }

    // UPDATE PAX OR PRICE
    const handleUpdateLineItem = async (selectionId: string, field: 'pax' | 'price_per_plate', value: string) => {
        if (!canEdit) return
        const typed = Math.max(0, parseFloat(value) || 0)
        const num = field === 'pax' ? Math.min(Math.trunc(typed), 1000000) : Math.min(Math.round(typed * 100) / 100, 10000000)
        setSelections(prev => prev.map(s => s.id === selectionId ? { ...s, [field]: num } : s))
        setHasUnsavedChanges(true)
        try {
            await queueSave.current(() => mustSave(supabase.from('menu_selections').update({ [field]: num }).eq('id', selectionId).select('id')))
        } catch (e) {
            alert("The change was not saved: " + errorText(e))
        }
    }

    // REMOVE AN ITEM FROM THE MENU LIST
    const handleRemoveItem = async (selectionId: string, itemToRemove: string) => {
        const selection = selections.find(s => s.id === selectionId)
        if (!selection || !canEdit) return
        const newItems = selection.selected_items.filter((i: string) => i !== itemToRemove)
        setSelections(prev => prev.map(s => s.id === selectionId ? { ...s, selected_items: newItems } : s))
        setHasUnsavedChanges(true)
        try {
            await queueSave.current(() => mustSave(supabase.from('menu_selections').update({ selected_items: JSON.stringify(newItems) }).eq('id', selectionId).select('id')))
        } catch (e) {
            alert("The change was not saved: " + errorText(e))
        }
    }

    // SAVE EVENT SETTINGS
    const handleSaveSettings = async () => {
        openSaveRevisionModal("Updated event settings and client details")
    }

    // MAP HANDLER
    const handleMapSelect = (loc: VenueLocation) => {
        if (!canEdit) return
        setFullAddress(loc.display_name)
        setCity(loc.address.city || loc.address.town || loc.address.village || loc.address.county || '')
        setState(loc.address.state || loc.address.region || '')
        if (loc.address.amenity || loc.address.building) {
            setVenueName(loc.address.amenity || loc.address.building || '')
        }
        setGoogleMapsLink(venueLink(loc))
        setHasUnsavedChanges(true)
    }

    // CALCULATE TOTALS
    const { grandTotal, gst, finalAmount } = quoteTotals(selections)
    // Only what is filled in under Settings: a made-up account number must never reach a client
    const bankDetails: [string, string][] = [
        ["A/c Holder's Name", appSettings?.bank_account_name], ['Bank Name', appSettings?.bank_name], ['A/c No', appSettings?.bank_account_no],
        ['IFS Code', appSettings?.bank_ifsc], ['Branch', appSettings?.bank_branch],
    ].filter((row): row is [string, string] => !!row[1]?.trim())

    // The PDF's built-in letters cover English only, so other scripts would print as wrong signs
    const pdfWarning = () => {
        const texts = [clientName, clientContact, clientAddress, clientCity, clientState, venueName, fullAddress, city, state,
            ...selections.flatMap(s => s.selected_items), ...terms.filter(t => t.selected).map(t => t.text),
            ...(includeAnnexureC ? annexureCRows.flatMap(row => [row.meal, row.timings, row.charges]) : [])]
        const odd = texts.find(text => /[^\x00-\xff]/.test(pdfText(text || '')))
        return odd ? `The PDF can only show English letters, so this will print wrongly:\n\n${odd}\n\nPlease write it in English letters, or use the Word file.` : ''
    }

    // PRINT PDF (Native jsPDF implementation with optimized layout and pagination)
    const makeQuotationPDF = async () => {
        const doc = new jsPDF()
        let yPos = 14

        // 1. Logo Fetching
        try {
            const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
            const response = await fetch(`${currentOrigin}/logo.png`)
            if (response.ok) {
                const blob = await response.blob()
                const base64Logo = await new Promise<string>((resolve, reject) => {
                    const img = new Image()
                    img.onload = () => {
                        const canvas = document.createElement('canvas')
                        const MAX_WIDTH = 300
                        let width = img.width
                        let height = img.height

                        if (width > MAX_WIDTH) {
                            height = Math.round((height * MAX_WIDTH) / width)
                            width = MAX_WIDTH
                        }

                        canvas.width = width
                        canvas.height = height
                        const ctx = canvas.getContext('2d')
                        if (ctx) {
                            ctx.fillStyle = '#FFFFFF'
                            ctx.fillRect(0, 0, width, height)
                            ctx.drawImage(img, 0, 0, width, height)
                            resolve(canvas.toDataURL('image/jpeg', 0.8))
                        } else {
                            resolve('')
                        }
                    }
                    img.onerror = reject
                    img.src = URL.createObjectURL(blob)
                })

                if (base64Logo) {
                    // Add Logo: Scale cleanly to fit professionally without taking half the page
                    const reqWidth = 38
                    const imgProps = doc.getImageProperties(base64Logo)
                    const ratio = imgProps.height / imgProps.width
                    const reqHeight = reqWidth * ratio

                    const pageWidth = doc.internal.pageSize.getWidth()
                    doc.addImage(base64Logo, 'JPEG', (pageWidth - reqWidth) / 2, yPos, reqWidth, reqHeight)
                    yPos += reqHeight + 7
                }
            }
        } catch (error) {
            console.error("Failed to load logo for PDF", error)
        }

        // 2. Header Information
        const curDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-')
        const eventDateStr = new Date(event.event_date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-')
        const endDateStr = new Date(event.end_date || event.event_date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-')

        const startYForHeader = yPos
        doc.setFontSize(10.5)
        doc.setFont('helvetica', 'normal')
        doc.text('To,', 14, yPos)
        yPos += 4.5

        doc.setFont('helvetica', 'bold')
        const clientHeaderName = clientName || webClientDisplayName
        const nameLines = doc.splitTextToSize(pdfText(clientHeaderName), 125)
        doc.text(nameLines, 20, yPos)
        yPos += nameLines.length * 4.5

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        if (clientContact && clientContact !== clientHeaderName) {
            doc.text(pdfText(`Attn: ${clientContact}`), 20, yPos, { maxWidth: 170 })
            yPos += 4
        }
        if (clientAddress) {
            const splitAddr = doc.splitTextToSize(pdfText(clientAddress), 110)
            doc.text(splitAddr, 20, yPos)
            yPos += (splitAddr.length * 4)
        }
        const clientLocPDF = [clientCity, clientState].filter(Boolean).join(', ')
        if (clientLocPDF) {
            doc.text(clientLocPDF, 20, yPos)
            yPos += 4
        }
        if (clientGst) {
            doc.text(`GSTIN: ${clientGst}`, 20, yPos)
            yPos += 4
        }
        const clientContactLinePDF = [clientMobile, clientEmail].filter(Boolean).join(' | ')
        if (clientContactLinePDF) {
            const contactLines = doc.splitTextToSize(pdfText(clientContactLinePDF), 170)
            doc.text(contactLines, 20, yPos)
            yPos += contactLines.length * 4
        }

        // Date right aligned
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9.5)
        doc.text(`Date: ${curDate}`, doc.internal.pageSize.getWidth() - 14, startYForHeader, { align: 'right' })

        yPos += 3
        doc.setFontSize(9.5)
        doc.setFont('helvetica', 'bold')
        doc.text(`Event Date : ${eventDateStr} ${days > 1 ? 'to ' + endDateStr : ''}`, 14, yPos)
        yPos += 5

        const venuePartsPDF = [
            venueName,
            fullAddress,
            [city, state, venueZipcode ? `PIN: ${venueZipcode}` : ''].filter(Boolean).join(', ')
        ].filter(Boolean)

        if (venuePartsPDF.length > 0) {
            doc.setFont('helvetica', 'bold')
            doc.text('Venue :', 14, yPos)
            doc.setFont('helvetica', 'normal')
            const venueLines = doc.splitTextToSize(pdfText(venuePartsPDF.join(', ')), doc.internal.pageSize.getWidth() - 44)
            doc.text(venueLines, 30, yPos)
            yPos += (venueLines.length * 4.5) + 5
        } else {
            yPos += 5
        }

        // 3. Render Tables natively using autoTable
        selections.forEach((sel) => {
            const groupedItems: Record<string, string[]> = {}
            sel.selected_items.forEach((item: string) => {
                const station = itemStationMap[item] || 'OTHER'
                if (!groupedItems[station]) groupedItems[station] = []
                groupedItems[station].push(item)
            })

            // Every counter as one block, with its height in the table (8.5 pt letters and the cell padding)
            const lineHeight = (8.5 * 1.15) / doc.internal.scaleFactor
            doc.setFont('helvetica', 'normal')
            doc.setFontSize(8.5)
            const blocks = Object.entries(groupedItems).flatMap(([station, items]) => {
                const label = station !== 'OTHER' ? station.toUpperCase() : 'CUSTOM REQUESTS'
                const parts: { label: string; items: string[]; height: number }[] = []
                // A very long counter is cut into parts, so no block is taller than a page
                for (let i = 0; i < items.length; i += 30) {
                    const part = items.slice(i, i + 30)
                    const lines = part.reduce((sum, item) => sum + doc.splitTextToSize(pdfText(item), 132).length, 0)
                    parts.push({ label, items: part, height: (lines + 1) * lineHeight + 6 })
                }
                return parts
            })

            const MENU_BOTTOM = 10
            const headHeight = lineHeight + 5
            const pageHeight = doc.internal.pageSize.getHeight()
            const priceStyles = { halign: 'center', valign: 'middle', fontStyle: 'bold', fontSize: 10, lineWidth: { top: 0, right: 0.1, bottom: 0.1, left: 0.1 }, lineColor: [0, 0, 0] }
            let next = 0
            let firstPart = true

            // The menu starts right under what is above it. What does not fit goes on on the next page.
            do {
                let room = pageHeight - MENU_BOTTOM - (yPos + 1.5) - headHeight
                if (room < (blocks[next]?.height ?? 10)) {
                    doc.addPage()
                    yPos = 14
                    room = pageHeight - MENU_BOTTOM - (yPos + 1.5) - headHeight
                }
                const onThisPage: typeof blocks = []
                while (next < blocks.length && (onThisPage.length === 0 || blocks[next].height <= room)) {
                    room -= blocks[next].height
                    onThisPage.push(blocks[next])
                    next++
                }

                const price = firstPart ? `Rs. ${lineTotal(sel).toLocaleString('en-IN')} /-` : ''
                const contentBody: any[] = []
                onThisPage.forEach((block, index) => {
                    contentBody.push([
                        {
                            content: pdfText(block.label),
                            styles: {
                                fontStyle: 'bold',
                                textColor: [180, 83, 9],
                                cellPadding: { top: 2.5, bottom: 0.5, left: 3, right: 3 },
                                fontSize: 8.5,
                                halign: 'left',
                                lineWidth: { top: index === 0 ? 0 : 0.1, right: 0, bottom: 0, left: 0.1 },
                                lineColor: [0, 0, 0]
                            }
                        }
                    ])
                    contentBody.push([
                        {
                            content: pdfText(block.items.join('\n')),
                            styles: {
                                fontStyle: 'normal',
                                cellPadding: { top: 0.5, bottom: 2.5, left: 3, right: 3 },
                                halign: 'left',
                                fontSize: 8.5,
                                lineWidth: { top: 0, right: 0, bottom: index === onThisPage.length - 1 ? 0.1 : 0, left: 0.1 },
                                lineColor: [0, 0, 0]
                            }
                        }
                    ])
                })
                if (contentBody.length > 0) {
                    contentBody[0].push({ content: price, rowSpan: contentBody.length, styles: priceStyles })
                } else {
                    contentBody.push([
                        { content: 'No items selected.', styles: { fontStyle: 'italic', textColor: [220, 38, 38], cellPadding: 3, lineWidth: { top: 0, right: 0, bottom: 0.1, left: 0 }, lineColor: [0, 0, 0] } },
                        { content: price, styles: priceStyles }
                    ])
                }

                autoTable(doc, {
                    startY: yPos + 1.5,
                    head: [[{ content: `${sel.category_title} ( ${sel.pax} PAX )${firstPart ? '' : ' - continued'}`, colSpan: 2 }]],
                    body: contentBody,
                    theme: 'plain',
                    tableLineColor: [0, 0, 0],
                    tableLineWidth: 0,
                    showHead: 'firstPage',
                    styles: {
                        font: 'helvetica',
                        fontSize: 8.5,
                        textColor: [0, 0, 0],
                        lineWidth: 0,
                        lineColor: [0, 0, 0]
                    },
                    headStyles: {
                        fillColor: [249, 249, 249],
                        textColor: [0, 0, 0],
                        fontStyle: 'bold',
                        halign: 'center',
                        valign: 'middle',
                        cellPadding: 2.5,
                        lineWidth: 0.1,
                        lineColor: [0, 0, 0]
                    },
                    bodyStyles: {
                        halign: 'left',
                        valign: 'top',
                    },
                    columnStyles: {
                        0: { cellWidth: 138 },
                        1: { cellWidth: 44 }
                    },
                    // The blocks are measured above, so the table never has to break by itself
                    margin: { left: 14, right: 14, bottom: MENU_BOTTOM - 2 },
                    didDrawPage: (data) => {
                        yPos = data.cursor ? data.cursor.y : yPos
                    }
                })
                firstPart = false
            } while (next < blocks.length)

            yPos += 4
        })

        // 4. Notes Section
        const activeTerms = terms.filter(t => t.selected)
        doc.setFontSize(8.5)
        doc.setFont('helvetica', 'normal')
        const termLines: string[][] = activeTerms.map((term, idx) => doc.splitTextToSize(pdfText(`${idx + 1}. ${term.text}`), doc.internal.pageSize.getWidth() - 34))
        const estNotesHeight = 12 + termLines.flat().length * 4.5
        if (doc.internal.pageSize.getHeight() - yPos - 15 < Math.min(estNotesHeight, 45)) {
            doc.addPage()
            yPos = 14
        }
        yPos += 4
        doc.setFontSize(10)
        doc.setFont('helvetica', 'bold')
        doc.text('NOTE:', 14, yPos)
        yPos += 5

        doc.setFontSize(8.5)
        doc.setFont('helvetica', 'normal')

        if (activeTerms.length === 0) {
            doc.text("No additional terms.", 20, yPos)
            yPos += 4.5
        } else {
            termLines.forEach(lines => {
                if (yPos + lines.length * 4.5 > doc.internal.pageSize.getHeight() - 15) {
                    doc.addPage()
                    yPos = 18
                }
                doc.text(lines, 20, yPos)
                yPos += lines.length * 4.5
            })
        }

        // 5. Bank Details Section
        if (bankDetails.length > 0) {
        if (doc.internal.pageSize.getHeight() - yPos - 15 < 35) {
            doc.addPage()
            yPos = 14
        }
        yPos += 4
        doc.setFontSize(10)
        doc.setFont('helvetica', 'bold')
        doc.text('Bank Details:', 14, yPos)

        autoTable(doc, {
            startY: yPos + 2,
            body: bankDetails.map(([label, value]) => [label, pdfText(value)]),
            theme: 'grid',
            pageBreak: 'avoid',
            styles: {
                font: 'helvetica',
                fontSize: 8.5,
                cellPadding: 2,
                textColor: [0, 0, 0],
                lineColor: [0, 0, 0],
                lineWidth: 0.1,
            },
            columnStyles: {
                0: { cellWidth: 40, halign: 'left' },
                1: { cellWidth: 50, halign: 'left', fontStyle: 'bold' }
            },
            margin: { left: 14, bottom: 15 },
            didDrawPage: (data) => {
                yPos = data.cursor ? data.cursor.y : yPos
            }
        })
        }

        // 6. Annexure C
        if (includeAnnexureC && annexureCRows.length > 0) {
            const estAnnexureHeight = 9 + (annexureCRows.length + 1) * 7.5
            if (doc.internal.pageSize.getHeight() - yPos - 15 < estAnnexureHeight) {
                doc.addPage()
                yPos = 14
            }
            yPos += 6
            doc.setFontSize(10)
            doc.setFont('helvetica', 'bold')
            doc.setTextColor(65, 122, 185)
            doc.text('Annexure C - Event Timings & Extension Charges', 14, yPos)
            doc.setTextColor(0, 0, 0)

            autoTable(doc, {
                startY: yPos + 2.5,
                head: [['Meal Type', 'Timings', 'Extension Charges (Rs/Hour)']],
                body: annexureCRows.map(r => [r.meal, r.timings, r.charges].map(cell => pdfText(cell || ''))),
                theme: 'grid',
                pageBreak: 'avoid',
                styles: {
                    font: 'helvetica',
                    fontSize: 8.5,
                    cellPadding: 2,
                    textColor: [0, 0, 0],
                    lineColor: [0, 0, 0],
                    lineWidth: 0.1,
                    halign: 'left'
                },
                headStyles: {
                    fillColor: [255, 255, 255],
                    textColor: [0, 0, 0],
                    fontStyle: 'bold'
                },
                columnStyles: {
                    0: { cellWidth: 50 },
                    1: { cellWidth: 60 },
                    2: { cellWidth: 50 }
                },
                margin: { left: 14, bottom: 15 },
                didDrawPage: (data) => {
                    yPos = data.cursor ? data.cursor.y : yPos
                }
            })
        }

        return doc
    }

    const handleDownloadPDF = async () => {
        const warning = pdfWarning()
        if (warning) alert(warning)
        ;(await makeQuotationPDF()).save(`Quotation_${event.event_code}.pdf`)
    }

    /** Emails the sent quotation to the client and says clearly when that did not work. */
    const emailQuotation = async (): Promise<boolean> => {
        setIsEmailing(true)
        try {
            const pdfBase64 = (await makeQuotationPDF()).output('datauristring').split(',')[1]
            const { sentTo } = await portalRequest<{ sentTo: string[] }>('/api/send-quote', 'POST', { eventId: id, pdfBase64 })
            toast(`Emailed to ${sentTo.join(', ')}`)
            return true
        } catch (e) {
            alert(`No email was sent to the client: ${errorText(e)}\n\nPlease download the PDF and send it to them yourself.`)
            return false
        } finally {
            setIsEmailing(false)
        }
    }

    // DOWNLOAD WORD DOC (Updated to use native docx library for image embedding)
    const handleDownloadMenuSheet = async () => {
        let logoArrayBuffer: ArrayBuffer | null = null;
        try {
            const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
            const response = await fetch(`${currentOrigin}/logo.png`)
            if (response.ok) {
                logoArrayBuffer = await response.arrayBuffer()
            }
        } catch (error) {
            console.error("Failed to load logo for Word export", error)
        }

        const formattedDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-')
        const eventDateStr = new Date(event.event_date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-')
        const endDateStr = new Date(event.end_date || event.event_date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-')

        let clientDisplayName = 'Client Name'
        if (event.clients) {
            if (event.clients.contact_person && event.clients.entity_name) {
                clientDisplayName = `${event.clients.contact_person} (${event.clients.entity_name})`
            } else {
                clientDisplayName = event.clients.contact_person || event.clients.entity_name || 'Client Name'
            }
        }

        const noBorder = { top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } }

        const docChildren: any[] = []

        // 1. Image
        if (logoArrayBuffer) {
            docChildren.push(
                new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                        new ImageRun({
                            data: logoArrayBuffer,
                            transformation: { width: 200, height: 185 }, // Symmetrical scale of the roughly 1:1 original image
                            type: "png"
                        }),
                    ],
                    spacing: { after: 400 },
                })
            )
        }

        // 2. Header Table (To Client / Date)
        const clientCellChildren: Paragraph[] = [
            new Paragraph({ children: [new TextRun("To,")] }),
            new Paragraph({ children: [new TextRun({ text: clientName || clientDisplayName, bold: true })] }),
        ]
        if (clientContact && clientContact !== (clientName || clientDisplayName)) {
            clientCellChildren.push(new Paragraph({ children: [new TextRun({ text: `Attn: ${clientContact}`, color: "555555" })] }))
        }
        if (clientAddress) {
            clientCellChildren.push(new Paragraph({ children: [new TextRun(clientAddress)] }))
        }
        const clientLocDocx = [clientCity, clientState].filter(Boolean).join(', ')
        if (clientLocDocx) {
            clientCellChildren.push(new Paragraph({ children: [new TextRun(clientLocDocx)] }))
        }
        if (clientGst) {
            clientCellChildren.push(new Paragraph({ children: [new TextRun({ text: `GSTIN: ${clientGst}`, size: 18, color: "666666" })] }))
        }
        const clientContactLineDocx = [clientMobile, clientEmail].filter(Boolean).join(' | ')
        if (clientContactLineDocx) {
            clientCellChildren.push(new Paragraph({ children: [new TextRun({ text: clientContactLineDocx, size: 18, color: "777777" })] }))
        }

        docChildren.push(
            new Table({
                width: { size: 9000, type: WidthType.DXA },
                columnWidths: [5400, 3600],
                borders: noBorder,
                rows: [
                    new TableRow({
                        children: [
                            new TableCell({
                                borders: noBorder,
                                width: { size: 5400, type: WidthType.DXA },
                                children: clientCellChildren
                            }),
                            new TableCell({
                                borders: noBorder,
                                width: { size: 3600, type: WidthType.DXA },
                                children: [
                                    new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun(`Date: ${formattedDate}`)] }),
                                ]
                            })
                        ]
                    })
                ]
            })
        )

        // 3. Event Date
        docChildren.push(
            new Paragraph({
                spacing: { before: 200, after: 100 },
                children: [
                    new TextRun({ text: `Event Date : ${eventDateStr} ${days > 1 ? 'to ' + endDateStr : ''}`, bold: true })
                ]
            })
        )

        // 3b. Full Venue Address
        const venuePartsDocx = [
            venueName,
            fullAddress,
            [city, state, venueZipcode ? `PIN: ${venueZipcode}` : ''].filter(Boolean).join(', ')
        ].filter(Boolean)

        if (venuePartsDocx.length > 0) {
            docChildren.push(
                new Paragraph({
                    spacing: { after: 250 },
                    children: [
                        new TextRun({ text: "Venue : ", bold: true }),
                        new TextRun({ text: venuePartsDocx.join(', ') })
                    ]
                })
            )
        }

        // 4. Selections
        selections.forEach((sel) => {
            const groupedItems: Record<string, string[]> = {}
            sel.selected_items.forEach((item: string) => {
                const station = itemStationMap[item] || 'OTHER'
                if (!groupedItems[station]) groupedItems[station] = []
                groupedItems[station].push(item)
            })

            const itemParagraphs: Paragraph[] = []
            Object.entries(groupedItems).forEach(([station, items]) => {
                if (station !== 'OTHER') {
                    itemParagraphs.push(new Paragraph({ spacing: { before: 100 }, children: [new TextRun({ text: station, bold: true, color: "b45309" })] }))
                }
                items.forEach(item => {
                    itemParagraphs.push(new Paragraph({ children: [new TextRun({ text: item })] }))
                })
            })

            docChildren.push(
                new Paragraph({ spacing: { before: 200 } }),
                new Table({
                    width: { size: 9000, type: WidthType.DXA },
                    columnWidths: [6750, 2250],
                    layout: TableLayoutType.FIXED,
                    rows: [
                        // Category Header
                        new TableRow({
                            children: [
                                new TableCell({
                                    width: { size: 6750, type: WidthType.DXA },
                                    shading: { fill: "f9f9f9" },
                                    borders: { right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } },
                                    children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 100, after: 100 }, children: [new TextRun({ text: `${sel.category_title} ( ${sel.pax} PAX )`, bold: true })] })]
                                }),
                                new TableCell({
                                    width: { size: 2250, type: WidthType.DXA },
                                    shading: { fill: "f9f9f9" },
                                    borders: { left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } },
                                    children: []
                                })
                            ]
                        }),
                        // Items & Price
                        new TableRow({
                            children: [
                                new TableCell({
                                    width: { size: 6750, type: WidthType.DXA },
                                    margins: { left: 100, right: 100, top: 100, bottom: 100 },
                                    children: itemParagraphs
                                }),
                                new TableCell({
                                    width: { size: 2250, type: WidthType.DXA },
                                    margins: { left: 100, right: 100, top: 200, bottom: 100 },
                                    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `Rs. ${lineTotal(sel).toLocaleString('en-IN')} /-`, bold: true })] })]
                                })
                            ]
                        })
                    ]
                })
            )
            docChildren.push(new Paragraph({ spacing: { after: 200 } })) // Spacer between tables
        })

        // 5. Notes
        const activeTerms = terms.filter(t => t.selected)
        docChildren.push(
            new Paragraph({ spacing: { before: 400, after: 100 }, children: [new TextRun({ text: "NOTE:", bold: true })] })
        )

        if (activeTerms.length > 0) {
            activeTerms.forEach((term, index) => {
                docChildren.push(
                    new Paragraph({
                        text: `${index + 1}. ${term.text}`,
                        spacing: { after: 60 }
                    })
                )
            })
        } else {
            docChildren.push(new Paragraph({ text: "No additional terms." }))
        }

        // 6. Bank Details
        if (bankDetails.length > 0) {
            const cell = (text: string) => new TableCell({ margins: { top: 50, bottom: 50, left: 100, right: 100 }, children: [new Paragraph({ children: [new TextRun({ text })] })] })
            docChildren.push(
                new Paragraph({ spacing: { before: 300, after: 100 }, children: [new TextRun({ text: "Bank Details:", bold: true })] }),
                new Table({
                    width: { size: 9000, type: WidthType.DXA },
                    columnWidths: [4500, 4500],
                    rows: bankDetails.map(([label, value]) => new TableRow({ children: [cell(label), cell(/^(A\/c Holder|Bank|Branch)/.test(label) ? value.toUpperCase() : value)] }))
                })
            )
        }

        // 7. Annexure C
        if (includeAnnexureC && annexureCRows.length > 0) {
            docChildren.push(
                new Paragraph({ spacing: { before: 400, after: 100 }, children: [new TextRun({ text: "Annexure C - Event Timings & Extension Charges", bold: true, color: "417ab9" })] })
            )

            const makeAnnexureRow = (meal: string, timing: string, charges: string, isHeader = false) => {
                return new TableRow({
                    children: [
                        new TableCell({ margins: { top: 50, bottom: 50, left: 100, right: 100 }, children: [new Paragraph({ children: [new TextRun({ text: meal, bold: isHeader })] })] }),
                        new TableCell({ margins: { top: 50, bottom: 50, left: 100, right: 100 }, children: [new Paragraph({ children: [new TextRun({ text: timing, bold: isHeader })] })] }),
                        new TableCell({ margins: { top: 50, bottom: 50, left: 100, right: 100 }, children: [new Paragraph({ children: [new TextRun({ text: charges, bold: isHeader })] })] }),
                    ]
                })
            }

            const annexureDocxRows = [
                makeAnnexureRow("Meal Type", "Timings", "Extension Charges (Rs/Hour)", true),
                ...annexureCRows.map(r => makeAnnexureRow(r.meal, r.timings, r.charges))
            ]

            docChildren.push(
                new Table({
                    width: { size: 9000, type: WidthType.DXA },
                    columnWidths: [3000, 3000, 3000],
                    rows: annexureDocxRows
                })
            )
        }

        // Generate and Download
        const docx = new Document({
            styles: {
                default: {
                    document: { run: { font: "Arial", size: 22 } } // 11pt = 22 half-points
                }
            },
            sections: [{
                properties: {},
                children: docChildren
            }]
        })

        Packer.toBlob(docx).then(blob => {
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `Quotation_${event.event_code}.docx`
            link.click()
            URL.revokeObjectURL(url)
        })
    }

    const handleSubmitToClient = async () => {
        if (hasUnsavedChanges) {
            alert("You have unsaved changes. Press Save changes first, then send the quotation.")
            return
        }
        const warning = pdfWarning()
        const confirmed = window.confirm(`${warning && warning + '\n\n'}Send this quotation to the client${clientEmail ? ` at ${clientEmail}` : ''}? You will need to unlock it before you can change it again.`)
        if (!confirmed) return

        const adminName = await getCurrentActorName()
        const districtState = [city, state].filter(Boolean).join(', ') || 'Karnataka'

        try {
            if (await menuChangedElsewhere()) {
                alert('Nothing was sent, because the menu was changed while this page was open.\n\nPress "Load latest menu from client", check the quotation, then send it.')
                return
            }
            await mustSave(supabase.from('events').update({
                // An accepted event stays accepted when its quotation is sent again
                status: event.status === 'confirmed' ? 'confirmed' : 'sent',
                quote_status: 'sent',
                quote_submitted: true,
            }).eq('id', id).select('id'))
        } catch (e) {
            alert("The quotation was not submitted: " + errorText(e))
            return
        }

        setIsQuoteLocked(true)

        const emailed = await emailQuotation()

        await recordActivity({
            actorName: adminName,
            clientName: clientName || 'Client',
            action: 'Submitted Quote',
            districtState,
            eventStartDate: startDate,
            eventCode: event.event_code || 'EVENT',
            details: `Quotation submitted to client and locked to edit. ${emailed ? 'Emailed to the client.' : 'No email was sent.'}`
        })

        fetchData()
    }

    const handleUnlockForEdit = async () => {
        if (isEventConcluded) {
            alert("Cannot edit quotation: Event has closed and is permanently archived.")
            return
        }
        const adminName = await getCurrentActorName()
        const districtState = [city, state].filter(Boolean).join(', ') || 'Karnataka'

        try {
            await mustSave(supabase.from('events').update({
                quote_status: 'draft',
                quote_submitted: false,
            }).eq('id', id).select('id'))
        } catch (e) {
            alert("The quotation was not unlocked: " + errorText(e))
            return
        }

        setIsQuoteLocked(false)
        setShowEditReasonModal(false)

        await recordActivity({
            actorName: adminName,
            clientName: clientName || 'Client',
            action: 'Edited Quotation',
            districtState,
            eventStartDate: startDate,
            eventCode: event.event_code || 'EVENT',
            details: editReason ? `Reason: ${editReason}` : 'Unlocked for editing'
        })

        toast('Unlocked. The client can open it again after you send it.')
        setEditReason('')
        fetchData()
    }

    const handleRefreshMenu = async () => {
        if (hasUnsavedChanges && !window.confirm("Load the latest menu? Changes you have not saved will be lost.")) return
        if (!await fetchData()) return
        setHasUnsavedChanges(false)
        toast('Latest menu loaded')
    }

    const handleToggleLockMenu = async () => {
        // On now: lock it. Off for any reason: staff allow one more change.
        const nextState = !getMenuLock(event)
        try {
            await mustSave(supabase.from('events').update({ menu_locked: nextState }).eq('id', id).select('id'))
        } catch (e) {
            alert("The menu lock was not changed: " + errorText(e))
            return
        }
        setEvent((prev: any) => ({ ...prev, menu_locked: nextState }))

        const adminName = await getCurrentActorName()
        await recordActivity({
            actorName: adminName,
            clientName: clientName || 'Client',
            action: nextState ? 'Locked Menu' : 'Unlocked Menu',
            districtState: [city, state].filter(Boolean).join(', ') || 'Karnataka',
            eventStartDate: startDate,
            eventCode: event.event_code || 'EVENT',
            details: nextState ? 'Admin locked menu editing for client' : 'Admin unlocked menu editing to allow client edits'
        })

        toast(nextState ? 'Menu locked. The client cannot change it.' : 'The client can change the menu now.')
    }

    if (loading) return <div className="min-h-dvh flex items-center justify-center text-gray-500">Loading Quote...</div>
    if (!event) return (
        <div className="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
            <h1 className="text-lg font-semibold">This quotation was not found</h1>
            <p className="text-gray-500">The link may be wrong, or the event was removed.</p>
            <Link href="/" className={btn.secondary}>Go to events</Link>
        </div>
    )

    const inputClass = `${field} w-full disabled:bg-gray-50`
    const labelClass = "block text-sm font-medium text-gray-600 mb-1"

    let webClientDisplayName = 'Client Name'
    if (event && event.clients) {
        if (event.clients.contact_person && event.clients.entity_name) {
            webClientDisplayName = `${event.clients.contact_person} (${event.clients.entity_name})`
        } else {
            webClientDisplayName = event.clients.contact_person || event.clients.entity_name || 'Client Name'
        }
    }

    const progress = getProgress(event, selections.length > 0)
    const menuLock = getMenuLock(event) // the same rule the client's page follows
    const menuIsFinal = menuLock === 'closed' || menuLock === 'cancelled'
    const copyMenuLink = () => navigator.clipboard.writeText(`${window.location.origin}/client-menu/${id}`)
        .then(() => toast('Menu link copied'))
        .catch(() => alert(`The link could not be copied. Here it is:\n${window.location.origin}/client-menu/${id}`))
    // "Day 1 (2 Jan) - BREAKFAST" is stored as one title
    const mealName = (title: string) => nice(title.split(' - ').slice(1).join(' - ') || title)
    const dayName = (title: string) => title.includes(' - ') ? title.split(' - ')[0] : ''
    const panelText = isEventConcluded ? 'The date has passed, so nothing can be changed.'
        : isQuoteLocked ? 'The client can open it. Prices are locked.'
        : selections.length === 0 ? 'Send the menu link so the client can choose.'
        : 'Check the prices, then send it.'
    const linkRow = 'w-full flex items-center gap-2.5 h-9 max-lg:h-11 text-left text-[15px] font-medium hover:text-leaf-700 disabled:opacity-50 disabled:cursor-not-allowed'
    const modalText = `${field} w-full`
    const modalArea = `${field} w-full h-auto py-2.5`

    return (
        <div className="min-h-dvh pb-24 print:bg-white print:pb-0">
            {!isClientPreview ? (
                <header className="sticky top-0 z-50 bg-white border-b border-gray-200 px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-3 print:hidden">
                    <Link href="/" aria-label="Back to events" className="h-10 w-10 -ml-2 flex items-center justify-center rounded-lg text-gray-500 hover:text-ink hover:bg-gray-100"><ArrowLeft size={22} /></Link>
                    <div className="min-w-0 flex-1">
                        <h1 className="text-lg sm:text-xl font-semibold leading-tight truncate">{event.clients?.entity_name || event.event_code}</h1>
                        <p className="text-sm text-gray-500 truncate">{dateRange(event.event_date, event.end_date, 'long')}, {event.event_code}</p>
                    </div>
                    <nav className="order-last lg:order-none w-full lg:w-auto flex gap-1 overflow-x-auto">
                        {[['quote', 'Quotation'], ['settings', 'Event details'], ['history', `Old versions ${versions.length || ''}`]].map(([id, label]) => (
                            <button key={id} onClick={() => setActiveTab(id)} className={tab(activeTab === id)}>{label}</button>
                        ))}
                    </nav>
                    <div className="lg:flex-1 flex justify-end">
                        {hasUnsavedChanges && canEdit
                            ? <button onClick={() => openSaveRevisionModal()} className={btn.primary}><Save size={17} /> Save changes</button>
                            : <span className="hidden sm:flex items-center gap-2 text-sm text-gray-500"><Check size={16} /> All changes saved</span>}
                    </div>
                </header>
            ) : (
                <header className="sticky top-0 z-50 bg-white border-b border-gray-200 px-4 sm:px-8 py-3 flex justify-between items-center gap-3 print:hidden">
                    <h1 className="text-lg sm:text-xl font-semibold">Your quotation</h1>
                    <button onClick={handleDownloadPDF} className={btn.primary}><FileText size={17} /> Download PDF</button>
                </header>
            )}

            {/* EDIT REASON MODAL */}
            {showEditReasonModal && (
                <div className="sheet fixed inset-0 z-[9999] bg-night/50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
                        <h3 className="text-lg font-semibold">Unlock this quotation</h3>
                        <p className="text-[15px] text-gray-500">The client cannot open the quotation until you send it again. You can note why you are changing it.</p>
                        <textarea
                            value={editReason}
                            onChange={e => setEditReason(e.target.value)}
                            placeholder="For example: 50 more guests for lunch"
                            className={modalArea}
                        />
                        <div className="flex justify-end gap-3 pt-2">
                            <button onClick={() => setShowEditReasonModal(false)} className={btn.secondary}>Cancel</button>
                            <button onClick={handleUnlockForEdit} className={btn.primary}>Unlock</button>
                        </div>
                    </div>
                </div>
            )}

            {/* SAVE REVISION MODAL */}
            {showSaveRevisionModal && (
                <div className="sheet fixed inset-0 z-[9999] bg-night/50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <h3 className="text-lg font-semibold">Save changes</h3>
                            </div>
                            <span className="text-xs font-semibold text-leaf-600 bg-leaf-50 px-2.5 py-1 rounded-full">
                                Version {(versions[0]?.versionNumber || 0) + 1}
                            </span>
                        </div>
                        <p className="text-[15px] text-gray-500">
                            The version you had before stays in Old versions, so you can always go back.
                        </p>

                        <div className="space-y-3">
                            <div>
                                <label className="block text-sm font-medium mb-1">Your name</label>
                                <input
                                    type="text"
                                    value={revisionActorName}
                                    onChange={e => setRevisionActorName(e.target.value)}
                                    placeholder="Your name"
                                    className="w-full border border-gray-300 p-2.5 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-leaf-500 text-ink bg-white"
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    What changed? <span className="text-red-500">*</span>
                                </label>
                                <textarea
                                    value={revisionReason}
                                    onChange={e => setRevisionReason(e.target.value)}
                                    placeholder="For example: 50 more guests for lunch"
                                    rows={3}
                                    className={modalArea}
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-3">
                            <button
                                onClick={() => setShowSaveRevisionModal(false)}
                                disabled={saving}
                                className={btn.secondary}
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleCommitRevision}
                                disabled={saving}
                                className={btn.primary}
                            >
                                {saving ? 'Saving…' : 'Save changes'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ROLLBACK / RESTORE CONFIRMATION MODAL */}
            {selectedVersionForRestore && (
                <div className="sheet fixed inset-0 z-[9999] bg-night/50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-4">
                        <div className="flex items-center gap-2">
                            <div>
                                <h3 className="text-lg font-semibold">
                                    Go back to version {selectedVersionForRestore.versionNumber}
                                </h3>
                                <p className="text-[15px] text-gray-500">
                                    Saved on {new Date(selectedVersionForRestore.createdAt).toLocaleString('en-GB')} by {selectedVersionForRestore.actorName}
                                </p>
                            </div>
                        </div>

                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1">
                                                        <p className="text-xs text-amber-800">
                                The menu, guests, prices, dates, venue, client details and terms go back to version {selectedVersionForRestore.versionNumber}. What you have now is kept in Old versions.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <label className="block text-sm font-medium">
                                Why are you going back? <span className="text-red-500">*</span>
                            </label>
                            <textarea
                                value={rollbackReason}
                                onChange={e => setRollbackReason(e.target.value)}
                                placeholder="For example: the client preferred the earlier price"
                                rows={3}
                                className={modalArea}
                            />
                        </div>

                        <div className="flex justify-end gap-3">
                            <button
                                onClick={() => { setSelectedVersionForRestore(null); setRollbackReason('') }}
                                disabled={isRestoring}
                                className={btn.secondary}
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleRestoreVersion}
                                disabled={isRestoring}
                                className={btn.primary}
                            >
                                {isRestoring ? 'Going back…' : `Use version ${selectedVersionForRestore.versionNumber}`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* VIEW SNAPSHOT MODAL */}
            {selectedVersionForView && (
                <div className="sheet fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90dvh] shadow-2xl flex flex-col overflow-hidden">
                        <div className="p-5 border-b flex justify-between items-center bg-gray-50">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="px-2.5 py-0.5 rounded-full bg-leaf-600 text-white font-bold text-xs whitespace-nowrap">
                                        Version {selectedVersionForView.versionNumber}
                                    </span>
                                    <span className="font-semibold text-gray-700 text-sm">
                                        Saved by {selectedVersionForView.actorName}
                                    </span>
                                </div>
                                <p className="text-xs text-gray-500 mt-0.5">
                                    Saved on {new Date(selectedVersionForView.createdAt).toLocaleString('en-GB')}
                                </p>
                            </div>
                            <button
                                onClick={() => setSelectedVersionForView(null)}
                                aria-label="Close" className="tap p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-6 text-xs text-ink">
                            {/* Reason Box */}
                            <div className="bg-leaf-50 border border-leaf-100 rounded-xl p-3">
                                <span className="text-xs font-bold text-leaf-600 block mb-1">What changed</span>
                                <p className="font-medium text-leaf-950 text-sm ">{selectedVersionForView.reason}</p>
                            </div>

                            {/* Summary Grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <span className="text-xs font-semibold text-gray-500 ">Meals</span>
                                    <p className="text-sm font-bold text-ink mt-0.5">₹{Math.round(selectedVersionForView.snapshot.financials?.grandTotal || 0).toLocaleString('en-IN')}</p>
                                </div>
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <span className="text-xs font-semibold text-gray-500 ">GST 18%</span>
                                    <p className="text-sm font-bold text-ink mt-0.5">₹{Math.round(selectedVersionForView.snapshot.financials?.gst || 0).toLocaleString('en-IN')}</p>
                                </div>
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <span className="text-xs font-semibold text-gray-500 ">Total</span>
                                    <p className="text-base font-bold text-leaf-600 mt-0.5">₹{Math.round(selectedVersionForView.snapshot.financials?.finalAmount || 0).toLocaleString('en-IN')}</p>
                                </div>
                                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                                    <span className="text-xs font-semibold text-gray-500 ">Guests</span>
                                    <p className="text-sm font-bold text-ink mt-0.5">
                                        {selectedVersionForView.snapshot.selections?.reduce((sum, s) => sum + (s.pax || 0), 0)}
                                    </p>
                                </div>
                            </div>

                            {/* Menu Selections Table */}
                            <div>
                                <h4 className="font-bold text-sm text-gray-700 mb-2">Menu in this version</h4>
                                <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100">
                                    {selectedVersionForView.snapshot.selections?.map((sel, sIdx) => (
                                        <div key={sIdx} className="p-3 bg-white">
                                            <div className="flex flex-wrap justify-between items-center gap-x-3 font-semibold mb-1">
                                                <span className="text-amber-800">{sel.category_title}</span>
                                                <span className="text-gray-600 ">
                                                    {sel.pax} guests × ₹{sel.price_per_plate} = ₹{(sel.pax * sel.price_per_plate).toLocaleString('en-IN')}
                                                </span>
                                            </div>
                                            <div className="flex flex-wrap gap-1.5 mt-1">
                                                {(sel.selected_items || []).map((item, iIdx) => (
                                                    <span key={iIdx} className="bg-gray-100 text-gray-700 px-2 py-0.5 rounded text-xs">
                                                        {item}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Venue & Dates */}
                            <div className="grid grid-cols-2 gap-4 bg-gray-50 p-4 rounded-xl border border-gray-100">
                                <div>
                                    <span className="text-xs font-semibold text-gray-500 ">Dates</span>
                                    <p className="font-semibold text-gray-800 mt-0.5">
                                        {selectedVersionForView.snapshot.event.startDate} to {selectedVersionForView.snapshot.event.endDate || selectedVersionForView.snapshot.event.startDate}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-xs font-semibold text-gray-500 ">Venue</span>
                                    <p className="font-semibold text-gray-800 mt-0.5">
                                        {selectedVersionForView.snapshot.event.venueName || selectedVersionForView.snapshot.event.city || 'N/A'}
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 border-t bg-gray-50 flex justify-between items-center">
                            <span className="text-xs text-gray-500 font-medium">
                                
                            </span>
                            <button
                                onClick={() => setSelectedVersionForView(null)}
                                className={btn.primary}
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div className={`mx-auto px-3 sm:px-6 my-4 lg:my-6 print:my-0 print:px-0 print:max-w-full ${isClientPreview ? 'max-w-4xl' : activeTab === 'quote' ? 'max-w-[1340px]' : 'max-w-5xl'}`}>

                {/* === QUOTE TAB === */}
                {activeTab === 'quote' && (
                    <div className="flex flex-col lg:flex-row gap-5 lg:gap-7 items-stretch lg:items-start">
                    <div className="flex-1 min-w-0 bg-white px-4 py-6 sm:p-10 lg:p-11 print:p-0 text-[15px]">

                        <div className="flex justify-between items-start gap-6">
                            <img src="/logo-tight.png" alt="The Rameshwaram Cafe" className="w-24 sm:w-28 shrink-0" />
                            <div className="text-right leading-snug min-w-0">
                                <p className="text-gray-500 mb-1.5">{new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                                <p className="text-base font-semibold">{clientName || webClientDisplayName}</p>
                                {clientContact && clientContact !== (clientName || webClientDisplayName) && <p>{clientContact}</p>}
                                {clientAddress && <p className="text-gray-500 whitespace-pre-line">{clientAddress}</p>}
                                {(clientCity || clientState) && <p className="text-gray-500">{[clientCity, clientState].filter(Boolean).join(', ')}</p>}
                                {clientGst && <p className="text-gray-500">GSTIN {clientGst}</p>}
                                {(clientMobile || clientEmail) && <p className="text-gray-500 break-words">{[clientMobile, clientEmail].filter(Boolean).join(', ')}</p>}
                            </div>
                        </div>

                        <div className="mt-6 rounded-[10px] bg-ground px-4 py-3.5 flex flex-wrap gap-x-14 gap-y-3">
                            <div><p className="text-sm text-gray-500">Event</p><p className="font-semibold">{dateRange(event.event_date, event.end_date, 'long')} {new Date(event.end_date || event.event_date).getFullYear()}{days > 1 ? `, ${days} days` : ''}</p></div>
                            {(venueName || fullAddress || city || state || venueZipcode) && (
                                <div className="flex-1 min-w-[220px]">
                                    <p className="text-sm text-gray-500">Venue</p>
                                    <p className="font-semibold">{venueName || city}</p>
                                    <p className="whitespace-pre-line text-gray-600">{[fullAddress, city, state, venueZipcode].filter(Boolean).join(', ')}</p>
                                    {googleMapsLink && <a href={googleMapsLink} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-leaf-700 hover:underline print:hidden">Open in Google Maps</a>}
                                </div>
                            )}
                        </div>

                        {selections.length === 0 && (
                            <div className="mt-8 rounded-xl border border-dashed border-gray-300 px-6 py-12 text-center">
                                <h2 className="text-lg font-semibold">No menu yet</h2>
                                <p className="mt-1 mb-4 text-gray-500">The meals show here as soon as the client chooses them.</p>
                                {!isClientPreview && <button onClick={copyMenuLink} className={btn.primary}><Link2 size={17} /> Copy menu link</button>}
                            </div>
                        )}

                        {/* MEALS */}
                        {selections.map((sel, idx) => {
                            const groupedItems: Record<string, string[]> = {}
                            sel.selected_items.forEach((item: string) => {
                                const station = itemStationMap[item] || 'OTHER'
                                if (!groupedItems[station]) groupedItems[station] = []
                                groupedItems[station].push(item)
                            })
                            const newDay = dayName(sel.category_title) !== (idx > 0 ? dayName(selections[idx - 1].category_title) : '')

                            return (
                                <div key={sel.id} className="print:break-inside-avoid">
                                    {newDay && <h2 className="text-lg font-semibold mt-7 mb-3">{dayName(sel.category_title)}</h2>}
                                    <section className="rounded-xl border border-gray-200 mb-3.5">
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 border-b border-gray-200">
                                            <h3 className="text-base font-semibold">{mealName(sel.category_title)}</h3>
                                            {canEdit && selections.length > 1 && (
                                                <div className="flex text-gray-500 print:hidden">
                                                    <button onClick={() => handleMoveCategory(idx, 'up')} disabled={idx === 0} className="tap p-1.5 hover:text-ink disabled:opacity-30" title="Move up" aria-label="Move up"><ArrowUp size={16} /></button>
                                                    <button onClick={() => handleMoveCategory(idx, 'down')} disabled={idx === selections.length - 1} className="tap p-1.5 hover:text-ink disabled:opacity-30" title="Move down" aria-label="Move down"><ArrowDown size={16} /></button>
                                                </div>
                                            )}
                                            {canEdit && <b className="sm:hidden print:hidden ml-auto font-semibold">{rupees(lineTotal(sel))}</b>}
                                            <div className={`flex items-center gap-2 sm:ml-auto ${canEdit ? 'max-sm:w-full' : 'ml-auto'}`}>
                                                {canEdit ? (
                                                    <span className="flex items-center gap-1.5 sm:gap-2 whitespace-nowrap print:hidden">
                                                        <input inputMode="numeric" type="number" min="0" placeholder="0" aria-label="Guests" value={sel.pax || ''} onChange={(e) => handleUpdateLineItem(sel.id, 'pax', e.target.value)}
                                                            className="h-9 max-lg:h-11 w-[72px] sm:w-20 rounded-lg border border-gray-300 text-center font-semibold outline-none focus:border-leaf-600" />
                                                        guests at ₹
                                                        <input inputMode="numeric" type="number" min="0" placeholder="0" aria-label="Price per plate" value={sel.price_per_plate || ''} onChange={(e) => handleUpdateLineItem(sel.id, 'price_per_plate', e.target.value)}
                                                            className="h-9 max-lg:h-11 w-[72px] sm:w-20 rounded-lg border border-gray-300 text-center font-semibold outline-none focus:border-leaf-600" />
                                                    </span>
                                                ) : null}
                                                <span className={canEdit ? 'hidden print:inline' : undefined}>{sel.pax} guests{!isClientPreview && ` at ${rupees(sel.price_per_plate)}`}</span>
                                                <b className={`sm:min-w-24 text-right font-semibold ${canEdit ? 'max-sm:hidden print:inline' : ''}`}>{rupees(lineTotal(sel))}</b>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-4 px-4 py-3.5">
                                            {Object.entries(groupedItems).map(([station, items]) => (
                                                <div key={station} className="leading-relaxed">
                                                    <h4 className="font-semibold text-[#8a5220]">{station === 'OTHER' ? 'Custom requests' : nice(station)}</h4>
                                                    {items.map((item, i) => <p key={i} className="leading-snug mt-0.5">{item}</p>)}
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                </div>
                            )
                        })}

                        {/* PAGE BREAK MAYBE FOR PRINT */}
                        <div className="print:break-inside-avoid text-sm mt-8">
                            {/* TERMS */}
                            <div className="mb-9">
                                <h2 className="text-lg font-semibold mb-2">Terms</h2>
                                <div className="space-y-1 max-lg:space-y-3">
                                    {terms.map((term, index) => (
                                        <div key={term.id} className={`flex items-start gap-2.5 ${!term.selected ? 'print:hidden' : ''} ${(!term.selected && isClientPreview) ? 'hidden' : ''}`}>
                                            {!isClientPreview && (
                                                <input
                                                    type="checkbox"
                                                    aria-label="Show this term in the quotation"
                                                    title="Show this term in the quotation"
                                                    checked={term.selected}
                                                    disabled={!canEdit}
                                                    onChange={(e) => {
                                                        const newTerms = [...terms]
                                                        newTerms[index].selected = e.target.checked
                                                        setTerms(newTerms)
                                                        setHasUnsavedChanges(true)
                                                    }}
                                                    className="mt-1.5 max-lg:mt-1 w-4 h-4 max-lg:w-6 max-lg:h-6 shrink-0 accent-leaf-700 print:hidden"
                                                />
                                            )}
                                            <span className={`py-0.5 ${!term.selected ? 'text-gray-500' : ''}`}>{term.selected ? terms.slice(0, index + 1).filter(t => t.selected).length + '.' : ''}</span>
                                            <textarea
                                                rows={1}
                                                value={term.text}
                                                readOnly={!canEdit}
                                                onChange={(e) => {
                                                    const newTerms = [...terms]
                                                    newTerms[index].text = e.target.value.replace(/\n/g, ' ')
                                                    setTerms(newTerms)
                                                    setHasUnsavedChanges(true)
                                                }}
                                                className={`flex-1 min-w-0 resize-none [field-sizing:content] bg-transparent py-0.5 border-b border-transparent outline-none ${canEdit ? 'hover:border-gray-300 focus:border-leaf-600' : ''} ${!term.selected ? 'text-gray-500 line-through' : ''}`}
                                                placeholder="Write the term"
                                            />
                                            {canEdit && <button
                                                onClick={() => {
                                                    setTerms(terms.filter(t => t.id !== term.id))
                                                    setHasUnsavedChanges(true)
                                                }}
                                                className="tap max-lg:-my-1.5 max-lg:-mr-2.5 p-1 text-gray-400 hover:text-red-600 print:hidden"
                                                title="Remove this term"
                                                aria-label="Remove this term"
                                            >
                                                <X size={17} />
                                            </button>}
                                        </div>
                                    ))}
                                </div>
                                {canEdit && (
                                    <button
                                        onClick={() => {
                                            setTerms([...terms, { id: 't' + Date.now(), text: 'New term', selected: true }])
                                            setHasUnsavedChanges(true)
                                        }}
                                        className={`${btn.quiet} -ml-4 print:hidden`}
                                    >
                                        <Plus size={17} /> Add a term
                                    </button>
                                )}
                            </div>

                            {/* BANK DETAILS */}
                            {bankDetails.length > 0 && <div>
                                <h2 className="text-lg font-semibold mb-2">Bank details</h2>
                                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
                                    {bankDetails.map(([k, v]) => (
                                        <div key={k} className="contents"><dt className="text-gray-500">{BANK_LABELS[k]}</dt><dd className="font-medium break-words min-w-0">{v}</dd></div>
                                    ))}
                                </dl>
                            </div>}

                            {/* ANNEXURE C */}
                            <div className={`mt-8 ${!includeAnnexureC ? 'print:hidden' : ''} ${(!includeAnnexureC && isClientPreview) ? 'hidden' : ''}`}>
                                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                                    <div className="flex flex-wrap items-center gap-3">
                                        <p className="text-lg font-semibold">Annexure C: timings and extra hours</p>
                                        {canEdit && (
                                            <label className="inline-flex items-center cursor-pointer gap-2 bg-gray-100 hover:bg-gray-200 px-3 py-1 max-lg:min-h-11 rounded-full text-[15px] font-semibold text-gray-700 transition print:hidden ">
                                                <input
                                                    type="checkbox"
                                                    checked={includeAnnexureC}
                                                    onChange={(e) => {
                                                        setIncludeAnnexureC(e.target.checked)
                                                        setHasUnsavedChanges(true)
                                                    }}
                                                    className="w-4 h-4 rounded text-ink focus:ring-black cursor-pointer"
                                                />
                                                <span>{includeAnnexureC ? 'In the quotation' : 'Not in the quotation'}</span>
                                            </label>
                                        )}
                                    </div>

                                    {canEdit && includeAnnexureC && (
                                        <div className="flex items-center gap-2 print:hidden">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const newRow = {
                                                        id: 'ac_' + Date.now(),
                                                        meal: 'Meal Slot',
                                                        timings: '00:00 - 00:00',
                                                        charges: extensionCharge
                                                    }
                                                    setAnnexureCRows([...annexureCRows, newRow])
                                                    setHasUnsavedChanges(true)
                                                }}
                                                className={btn.quiet}
                                            >
                                                <Plus size={17} /> Add a row
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (confirm("Put back the standard 4 meals and timings in Annexure C?")) {
                                                        setAnnexureCRows(usualAnnexureRows(extensionCharge))
                                                        setHasUnsavedChanges(true)
                                                    }
                                                }}
                                                className="max-lg:min-h-11 text-[15px] text-gray-500 hover:text-ink font-semibold px-2 py-1 transition"
                                                title="Reset to Defaults"
                                            >
                                                Use the usual rows
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {!includeAnnexureC ? (
                                    <div className="p-4 rounded-lg bg-gray-50 border border-dashed border-gray-300 text-gray-500 text-[15px] flex items-center justify-between print:hidden">
                                        <span>Not shown in the PDF, the Word file or to the client.</span>
                                        <button
                                            type="button"
                                            disabled={!canEdit}
                                            onClick={() => {
                                                setIncludeAnnexureC(true)
                                                setHasUnsavedChanges(true)
                                            }}
                                            className="underline font-semibold text-leaf-700 hover:text-leaf-900 ml-4"
                                        >
                                            Show it
                                        </button>
                                    </div>
                                ) : (
                                    <table className="stack w-full text-center">
                                        <thead>
                                            <tr className="bg-ground">
                                                <th className="border border-gray-200 p-1.5 px-4 text-[15px] text-left font-semibold w-1/3">Meal</th>
                                                <th className="border border-gray-200 p-1.5 px-4 text-[15px] font-semibold w-1/3">Timings</th>
                                                <th className="border border-gray-200 p-1.5 px-4 text-[15px] font-semibold w-1/3">Each extra hour (₹)</th>
                                                {canEdit && <th className="border border-gray-200 p-1 text-[15px] w-10 print:hidden"></th>}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {annexureCRows.map((row, idx) => (
                                                <tr key={row.id || idx} className="hover:bg-amber-50/20 transition-colors">
                                                    <td className="border border-gray-200 p-1 px-3 text-[15px] text-left">
                                                        {!canEdit ? (
                                                            <span>{row.meal}</span>
                                                        ) : (
                                                            <input
                                                                type="text"
                                                                value={row.meal}
                                                                onChange={(e) => {
                                                                    const updated = [...annexureCRows]
                                                                    updated[idx].meal = e.target.value
                                                                    setAnnexureCRows(updated)
                                                                    setHasUnsavedChanges(true)
                                                                }}
                                                                className="w-full bg-transparent border-b border-transparent hover:border-gray-300 focus:border-leaf-600 outline-none font-medium text-[15px]"
                                                                placeholder="e.g. Breakfast"
                                                            />
                                                        )}
                                                    </td>
                                                    <td data-label="Timings" className="border border-gray-200 p-1 px-3 text-[15px]">
                                                        {!canEdit ? (
                                                            <span>{row.timings}</span>
                                                        ) : (
                                                            <input
                                                                type="text"
                                                                value={row.timings}
                                                                onChange={(e) => {
                                                                    const updated = [...annexureCRows]
                                                                    updated[idx].timings = e.target.value
                                                                    setAnnexureCRows(updated)
                                                                    setHasUnsavedChanges(true)
                                                                }}
                                                                className="w-full text-center bg-transparent border-b border-transparent hover:border-gray-300 focus:border-leaf-600 outline-none text-[15px]"
                                                                placeholder="e.g. 7:00 AM - 11:00 AM"
                                                            />
                                                        )}
                                                    </td>
                                                    <td data-label="Each extra hour (₹)" className="border border-gray-200 p-1 px-3 text-[15px]">
                                                        {!canEdit ? (
                                                            <span>{row.charges}</span>
                                                        ) : (
                                                            <input
                                                                type="text"
                                                                value={row.charges}
                                                                onChange={(e) => {
                                                                    const updated = [...annexureCRows]
                                                                    updated[idx].charges = e.target.value
                                                                    setAnnexureCRows(updated)
                                                                    setHasUnsavedChanges(true)
                                                                }}
                                                                className="w-full text-center bg-transparent border-b border-transparent hover:border-gray-300 focus:border-leaf-600 outline-none font-semibold text-[15px]"
                                                                placeholder="Amount"
                                                            />
                                                        )}
                                                    </td>
                                                    {canEdit && (
                                                        <td className="end border border-gray-200 p-1 text-center print:hidden">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setAnnexureCRows(annexureCRows.filter((_, i) => i !== idx))
                                                                    setHasUnsavedChanges(true)
                                                                }}
                                                                className="tap text-gray-400 hover:text-red-600 font-semibold px-1 transition text-[15px]" aria-label="Remove this row"
                                                                title="Remove Row"
                                                            >
                                                                ✕
                                                            </button>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                            {annexureCRows.length === 0 && (
                                                <tr>
                                                    <td colSpan={canEdit ? 4 : 3} className="border border-gray-200 p-3 text-center text-[15px] text-gray-400 italic">
                                                        No timings or extension charges added. Press Add a row or Use the usual rows.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                )}
                                {!isClientPreview && includeAnnexureC && !extensionCharge && annexureCRows.some(row => !row.charges?.trim()) && (
                                    <p role="status" className="mt-2 text-[15px] text-amber-900 print:hidden">The usual charge for an extra hour is not set up yet, so it is empty here and in the PDF and Word file. Type the charge before you send this quotation.</p>
                                )}
                            </div>
                        </div>

                    </div>

                    {!isClientPreview && (
                        <aside className="order-first lg:order-none lg:w-[340px] shrink-0 lg:sticky lg:top-24 rounded-[14px] bg-white px-5 py-5 print:hidden">
                            <div className="flex items-center gap-3 pb-4 border-b border-gray-200">
                                <Flower done={progress.done} waiting={progress.waiting} size={40} />
                                <div><h2 className="text-[17px] font-semibold leading-tight">{progress.label}</h2><p className="text-sm text-gray-500">{panelText}</p></div>
                            </div>
                            {selections.length > 0 && (
                                <div className="hidden sm:block py-3.5 border-b border-gray-200 space-y-1.5">
                                    {selections.map(sel => (
                                        <div key={sel.id} className="flex justify-between gap-3 text-[15px]">
                                            <span>{mealName(sel.category_title)}<span className="text-gray-500">{dayName(sel.category_title) && `, ${(dayName(sel.category_title).match(/\((.*)\)/) || ['', dayName(sel.category_title)])[1]}`}</span></span>
                                            <span className="font-medium">{rupees(lineTotal(sel))}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="py-4 border-b border-gray-200">
                                <div className="flex justify-between text-gray-500"><span>Meals</span><span>{rupees(grandTotal)}</span></div>
                                <div className="flex justify-between text-gray-500 mt-1"><span>GST 18%</span><span>{rupees(gst)}</span></div>
                                <div className="flex justify-between items-baseline mt-2.5"><span className="text-base font-semibold">Total</span><span className="text-[27px] leading-none font-bold tracking-tight">{rupees(finalAmount)}</span></div>
                                <div className="mt-4 space-y-2.5">
                                    {!isEventConcluded && (isQuoteLocked
                                        ? <button onClick={() => setShowEditReasonModal(true)} className={`${btn.secondary} w-full h-11 max-lg:hidden`}><LockOpen size={17} /> Unlock to make changes</button>
                                        : <button onClick={handleSubmitToClient} disabled={selections.length === 0 || isEmailing} className={`${btn.primary} w-full h-11 text-base max-lg:hidden`}><Send size={17} /> Send to client</button>)}
                                    <div className="grid grid-cols-2 gap-2.5">
                                        <button onClick={handleDownloadPDF} className={btn.secondary}><FileText size={17} /> PDF</button>
                                        <button onClick={handleDownloadMenuSheet} className={btn.secondary}><FileText size={17} /> Word</button>
                                    </div>
                                </div>
                            </div>
                            <div className="py-4 border-b border-gray-200 flex items-center justify-between gap-3">
                                <div>
                                    <p className="font-semibold">Client can change the menu</p>
                                    <p className="text-sm text-gray-500">{menuLock ? MENU_LOCK_TEXT[menuLock] : 'Turn off to lock their menu'}</p>
                                </div>
                                <button type="button" role="switch" aria-checked={!menuLock} aria-label="Client can change the menu" disabled={menuIsFinal} onClick={handleToggleLockMenu}
                                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${menuLock ? 'bg-gray-400' : 'bg-leaf-700'}`}>
                                    <span className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white transition-transform ${menuLock ? '' : 'translate-x-5'}`} />
                                </button>
                            </div>
                            <div className="pt-3">
                                <button onClick={() => openSaveRevisionModal()} disabled={!canEdit} className={linkRow}><Save size={17} /> Save as a new version</button>
                                <button onClick={handleRefreshMenu} className={linkRow}><RefreshCw size={17} /> Load latest menu from client</button>
                                {isQuoteLocked && !isEventConcluded && event.status !== 'cancelled' && <button onClick={emailQuotation} disabled={isEmailing} className={linkRow}><Send size={17} /> {isEmailing ? 'Sending the email…' : 'Email the quotation again'}</button>}
                                <button onClick={copyMenuLink} className={linkRow}><Link2 size={17} /> Copy menu link</button>
                            </div>
                        </aside>
                    )}
                    {/* Phone and tablet: the total and the next step stay in reach while you scroll */}
                    {!isClientPreview && !isEventConcluded && selections.length > 0 && (
                        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-gray-200 px-4 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))] flex items-center justify-between gap-4 print:hidden">
                            <div className="leading-tight"><p className="text-sm text-gray-500">Total with GST</p><p className="text-xl font-bold tracking-tight">{rupees(finalAmount)}</p></div>
                            {isQuoteLocked
                                ? <button onClick={() => setShowEditReasonModal(true)} className={`${btn.secondary} h-12`}><LockOpen size={17} /> Unlock to change</button>
                                : <button onClick={handleSubmitToClient} disabled={isEmailing} className={`${btn.primary} h-12 px-6 text-base`}><Send size={17} /> Send to client</button>}
                        </div>
                    )}
                    </div>
                )}

                {activeTab === 'settings' && (
                    <div className="bg-white rounded-[14px] p-5 sm:p-8">
                        <div className="flex justify-between items-center mb-8 border-b border-gray-100 pb-4">
                            <h3 className="text-xl font-semibold">Event details</h3>
                            <button
                                onClick={handleSaveSettings}
                                disabled={saving || !canEdit}
                                className={btn.primary}
                            >
                                {saving ? 'Saving…' : 'Save changes'}
                            </button>
                        </div>

                        <fieldset disabled={!canEdit} className="grid grid-cols-1 lg:grid-cols-2 gap-10 min-w-0 disabled:opacity-60">

                            {/* LEFT COL */}
                            <div className="space-y-8">

                                {/* NEW: CLIENT DETAILS */}
                                <div className="space-y-4">
                                    <h4 className="text-[17px] font-semibold">Client</h4>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="col-span-1 sm:col-span-2">
                                            <label className={labelClass}>Client name</label>
                                            <input className={inputClass} value={clientName} onChange={e => { setClientName(e.target.value); setHasUnsavedChanges(true) }} />
                                        </div>
                                        <div><label className={labelClass}>GSTIN</label><input className={inputClass} value={clientGst} onChange={e => { setClientGst(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                        <div><label className={labelClass}>Contact person</label><input className={inputClass} value={clientContact} onChange={e => { setClientContact(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                        <div><label className={labelClass}>Mobile</label><input inputMode="tel" className={inputClass} value={clientMobile} onChange={e => { setClientMobile(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                        <div><label className={labelClass}>Email</label><input inputMode="email" autoCapitalize="none" className={inputClass} value={clientEmail} onChange={e => { setClientEmail(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                        <div className="col-span-1 sm:col-span-2">
                                            <label className={labelClass}>Address</label>
                                            <textarea className={`${field} w-full h-20 py-2`} value={clientAddress} placeholder="Street address, building, suite..." onChange={e => { setClientAddress(e.target.value); setHasUnsavedChanges(true) }} />
                                        </div>
                                        <div><label className={labelClass}>City</label><input className={inputClass} value={clientCity} placeholder="e.g. Bangalore" onChange={e => { setClientCity(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                        <div><label className={labelClass}>State</label><input className={inputClass} value={clientState} placeholder="e.g. Karnataka" onChange={e => { setClientState(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <h4 className="text-[17px] font-semibold">Dates</h4>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div><label className={labelClass}>First day</label><input type="date" className={inputClass} value={startDate} onChange={e => { setStartDate(e.target.value); setHasUnsavedChanges(true); if (!endDate) setEndDate(e.target.value) }} /></div>
                                        <div><label className={labelClass}>Last day</label><input type="date" className={inputClass} value={endDate} onChange={e => { setEndDate(e.target.value); setHasUnsavedChanges(true) }} min={startDate} /></div>
                                    </div>
                                    {days > 0 && <div className="bg-gray-100 p-2 rounded text-center text-xs font-semibold text-ink ">{days} Day Event</div>}

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label className={labelClass}>Type</label>
                                            <select className={inputClass} value={eventType} onChange={e => { setEventType(e.target.value as any); setHasUnsavedChanges(true) }}>
                                                <option value="B2B">B2B (Corporate)</option>
                                                <option value="B2C">B2C</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className={labelClass}>Size</label>
                                            <select className={inputClass} value={eventSize} onChange={e => { setEventSize(e.target.value as any); setHasUnsavedChanges(true) }}>
                                                <option value="Small">Small (Green)</option>
                                                <option value="Large">Large (Red)</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <h4 className="text-[17px] font-semibold">Point of Contact (Event Specific)</h4>
                                    <div><label className={labelClass}>Name</label><input className={inputClass} value={pocName} onChange={e => { setPocName(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div><label className={labelClass}>Mobile</label><input inputMode="tel" className={inputClass} value={pocMobile} onChange={e => { setPocMobile(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                        <div><label className={labelClass}>Email</label><input inputMode="email" autoCapitalize="none" className={inputClass} value={pocEmail} onChange={e => { setPocEmail(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                    </div>
                                </div>
                            </div>

                            {/* RIGHT COL */}
                            <div className="space-y-4">
                                <h4 className="text-[17px] font-semibold">Venue</h4>

                                <div>
                                    <label className={labelClass}>Google Maps link</label>
                                    <input inputMode="url"
                                        className={`${inputClass} text-leaf-600 underline`}
                                        value={googleMapsLink}
                                        onChange={e => { setGoogleMapsLink(e.target.value); setHasUnsavedChanges(true) }}
                                        placeholder="Paste maps link..."
                                    />
                                </div>

                                <div className="h-64 border border-gray-200 rounded overflow-hidden">
                                    <EventMap onLocationSelect={handleMapSelect} />
                                </div>

                                <div><label className={labelClass}>Venue name</label><input className={inputClass} value={venueName} onChange={e => { setVenueName(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                <div><label className={labelClass}>Venue address</label><textarea className={`${field} w-full h-20 py-2`} value={fullAddress} onChange={e => { setFullAddress(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div><label className={labelClass}>City</label><input className={inputClass} value={city} onChange={e => { setCity(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                    <div><label className={labelClass}>State</label><input className={inputClass} value={state} onChange={e => { setState(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                    <div><label className={labelClass}>PIN code</label><input inputMode="numeric" className={inputClass} value={venueZipcode} placeholder="e.g. 560001" onChange={e => { setVenueZipcode(e.target.value); setHasUnsavedChanges(true) }} /></div>
                                </div>
                            </div>
                        </fieldset>
                    </div>
                )}

                {/* === VERSIONS & HISTORY TAB === */}
                {activeTab === 'history' && (
                    <div className="space-y-7">
                        <div className="rounded-[14px] bg-white">
                            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-gray-200">
                                <div><h2 className="text-lg font-semibold">Old versions</h2><p className="text-gray-500">Every saved version stays here, so you can always go back.</p></div>
                                <button onClick={() => openSaveRevisionModal()} disabled={!canEdit} className={btn.secondary}><Save size={17} /> Save as a new version</button>
                            </div>
                            {versions.length === 0 ? <p className="px-5 py-10 text-center text-gray-500">Nothing saved yet.</p> : versions.map((ver, idx) => (
                                <div key={ver.id || idx} className="grid gap-x-5 gap-y-3 sm:grid-cols-[96px_1fr_auto_auto] sm:items-center px-5 py-4 border-b border-gray-200 last:border-0">
                                    <div><p className="font-semibold text-[17px]">Version {ver.versionNumber}</p>{idx === 0 && <p className="text-sm font-medium text-leaf-700">In use now</p>}</div>
                                    <div className="min-w-0">
                                        <p className="font-medium">{ver.reason}</p>
                                        {ver.changesSummary && ver.changesSummary !== ver.reason && <p className="text-sm text-gray-500">{ver.changesSummary}</p>}
                                        <p className="text-sm text-gray-500" title={ver.actorName}>{(ver.actorName || 'System').replace(/\s*\(.*\)$/, '')}, {new Date(ver.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                                    </div>
                                    <div className="sm:text-right"><p className="font-semibold text-[17px]">{rupees(ver.snapshot.financials?.finalAmount || 0)}</p><p className="text-sm text-gray-500">{ver.snapshot.selections?.length || 0} meals, with GST</p></div>
                                    <div className="flex gap-2 sm:w-[190px] sm:justify-end">
                                        <button onClick={() => setSelectedVersionForView(ver)} className={btn.secondary}>View</button>
                                        {idx > 0 && <button disabled={!canEdit} onClick={() => {
                                            setSelectedVersionForRestore(ver)
                                            setRollbackReason(`Went back to version ${ver.versionNumber}`)
                                        }} className={btn.soft}>Use this one</button>}
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="rounded-[14px] bg-white px-5 py-4">
                            <h2 className="text-lg font-semibold mb-1">What happened on this event</h2>
                            {eventAuditLogs.length === 0 ? <p className="py-6 text-gray-500">Nothing yet.</p> : eventAuditLogs.map((log, idx) => (
                                <div key={log.id || idx} className="py-3 flex flex-col sm:flex-row justify-between gap-x-6 border-b border-gray-200 last:border-0">
                                    <div className="min-w-0"><p title={log.actorName}><b className="font-semibold">{(log.actorName || 'System').replace(/\s*\(.*\)$/, '')}</b>: {log.action}</p>{log.details && <p className="text-sm text-gray-500 break-words">{log.details}</p>}</div>
                                    {log.timestamp && <span className="text-sm text-gray-500 whitespace-nowrap">{new Date(log.timestamp).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

            </div>
        </div>
    )
}
