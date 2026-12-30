'use client'
import { useState, useEffect, Suspense, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { ArrowLeft, Check, FileText, Minus, Plus, X } from 'lucide-react'
import { btn, field, nice, dateRange, toast } from '@/app/components/ui'
import { MenuPreset, getAllPresets, mapRowToPreset } from '@/app/lib/presets'
import { isBananaLeaf, type MenuLock } from '@/app/lib/menuRules'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

// --- TYPES ---
type MenuCategory = { id: string; title: string; stations: any[] }
type DaySession = { dayIndex: number; dateStr: string; categoryId: string; pax: number }
type SelectionKey = string // Format: "${dayIndex}_${categoryId}"

function ClientMenuContent() {
    const { id } = useParams()
    const searchParams = useSearchParams()
    const isPreview = searchParams.get('preview') === 'true' // Check for preview mode
    const isPrint = searchParams.get('print') === 'true' // Trigger print dialog on load

    const [event, setEvent] = useState<any>(null)

    // WIZARD STATE
    const [step, setStep] = useState(1) // 1 = meals and guests, 3 = dishes for one meal, 4 = check and send
    const [submitting, setSubmitting] = useState(false)
    const [submitted, setSubmitted] = useState(false)
    const [lock, setLock] = useState<MenuLock>(null)
    const [emailSent, setEmailSent] = useState(false)
    const [loadError, setLoadError] = useState('')
    const [isEventConcluded, setIsEventConcluded] = useState(false)

    // DATA STATE
    const [menuData, setMenuData] = useState<MenuCategory[]>([])
    const [loading, setLoading] = useState(true)
    const [eventDays, setEventDays] = useState<string[]>([])

    // USER SELECTIONS
    const [sessionConfig, setSessionConfig] = useState<Record<SelectionKey, number>>({})
    const [menuSelections, setMenuSelections] = useState<Record<SelectionKey, string[]>>({})

    const [savedMenu, setSavedMenu] = useState('') // the menu on the server when this page opened

    // ACTIVE SESSION (For Step 3)
    const [activeSession, setActiveSession] = useState<{ dayIndex: number; categoryId: string } | null>(null)

    // PRESET MENUS STATE
    const [presets, setPresets] = useState<MenuPreset[]>([])

    useEffect(() => {
        setPresets(getAllPresets()) // replaced by the live presets once the menu loads
    }, [])

    // 1. FETCH DATA
    useEffect(() => {
        async function fetchData() {
            setLoading(true)

            setLoadError('')
            const res = await fetch(`/api/client-menu/${id}`, { cache: 'no-store' }).catch(() => null)
            const data = await res?.json().catch(() => null)
            if (!res?.ok || !data) {
                setLoadError(data?.error || 'Could not load the menu. Please check your connection and try again.')
                setLoading(false)
                return
            }

            setEvent(data.event)
            setEventDays(data.days)
            setLock(data.lock)
            setIsEventConcluded(data.lock === 'closed' || data.lock === 'cancelled')
            const isLocked = data.lock !== null
            if (isLocked && !isPreview) setSubmitted(true) // Block editing if already submitted/locked

            setMenuData(data.categories.map((cat: any) => ({
                ...cat,
                stations: data.stations.filter((s: any) => s.category_id === cat.id).map((st: any) => ({
                    ...st,
                    items: data.items.filter((i: any) => i.station_id === st.id)
                }))
            })))
            if (data.presets.length > 0) setPresets(data.presets.map(mapRowToPreset))
            const selections = data.selections

            // Local Storage Recovery
            let restoredFromLocal = false
            const localConfig = localStorage.getItem(`menu_config_${id}`)
            const localSels = localStorage.getItem(`menu_sels_${id}`)
            // Unsent choices only count while the saved menu is still the one they were started from
            const base = JSON.stringify((selections || []).map((s: any) => [s.category_id, s.category_title, s.pax, s.selected_items]).sort())
            setSavedMenu(base)

            if (localConfig && localSels && !isLocked && !isPreview && (localStorage.getItem(`menu_base_${id}`) ?? '[]') === base) {
                try {
                    const config = JSON.parse(localConfig), sels = JSON.parse(localSels)
                    if (config && sels && typeof config === 'object' && typeof sels === 'object') {
                        setSessionConfig(config)
                        setMenuSelections(sels)
                        restoredFromLocal = true
                    }
                } catch (e) { }
            }

            if (selections && selections.length > 0 && !restoredFromLocal) {
                const newConfig: Record<SelectionKey, number> = {}
                const newSelections: Record<SelectionKey, string[]> = {}

                selections.forEach((sel: any) => {
                    const dayMatch = sel.category_title.match(/Day (\d+)/)
                    const dayIndex = dayMatch ? parseInt(dayMatch[1]) - 1 : 0
                    const key = `${dayIndex}_${sel.category_id}`
                    newConfig[key] = sel.pax
                    newSelections[key] = typeof sel.selected_items === 'string' ? JSON.parse(sel.selected_items) : sel.selected_items
                })

                setSessionConfig(newConfig)
                setMenuSelections(newSelections)

                if (isPreview || isLocked) {
                    setStep(4)
                }
            } else if (restoredFromLocal && (isPreview || isLocked)) {
                setStep(4)
            }

            setLoading(false)
        }
        if (id) fetchData()
    }, [id, isPreview])

    // AUTO-SAVE TO LOCAL STORAGE
    useEffect(() => {
        if (!loading && !submitted && !isPreview && Object.keys(sessionConfig).length > 0) {
            localStorage.setItem(`menu_config_${id}`, JSON.stringify(sessionConfig))
            localStorage.setItem(`menu_sels_${id}`, JSON.stringify(menuSelections))
            localStorage.setItem(`menu_base_${id}`, savedMenu)
        }
    }, [sessionConfig, menuSelections, loading, submitted, isPreview, id, savedMenu])

    // --- HELPERS ---
    const getSessionKey = (dayIndex: number, catId: string) => `${dayIndex}_${catId}`

    const toggleSession = (dayIndex: number, catId: string) => {
        const key = getSessionKey(dayIndex, catId)
        setSessionConfig(prev => {
            if (prev[key] !== undefined) {
                const copy = { ...prev }; delete copy[key]; return copy
            }
            // Start with the same number of guests as the meal before it
            const last = Object.values(prev).filter(n => n > 0).pop()
            return { ...prev, [key]: last || event?.pax_count || 0 }
        })
    }

    const updatePax = (dayIndex: number, catId: string, val: string) => {
        const key = getSessionKey(dayIndex, catId)
        const num = Math.max(0, parseInt(val) || 0)
        setSessionConfig(prev => ({ ...prev, [key]: num }))
    }

    const handleAddCustomItem = () => {
        if (!activeSession || isEventConcluded || event?.menu_locked) {
            if (isEventConcluded) alert("This event is over, so the menu cannot be changed.")
            else if (event?.menu_locked) alert("The cafe has locked this menu, so it cannot be changed.")
            return
        }
        const key = getSessionKey(activeSession.dayIndex, activeSession.categoryId)
        const input = document.getElementById('custom-item-input') as HTMLInputElement
        const name = input?.value?.trim()
        if (!name) return

        setMenuSelections(prev => {
            const current = prev[key] || []
            if (current.includes(name)) {
                alert("This dish is already on your list.")
                return prev
            }
            return {
                ...prev,
                [key]: [...current, name]
            }
        })
        if (input) input.value = ''
    }

    const removeCustomItem = (name: string) => {
        if (!activeSession || isEventConcluded || event?.menu_locked) {
            if (isEventConcluded) alert("This event is over, so the menu cannot be changed.")
            else if (event?.menu_locked) alert("The cafe has locked this menu, so it cannot be changed.")
            return
        }
        const key = getSessionKey(activeSession.dayIndex, activeSession.categoryId)
        setMenuSelections(prev => {
            const current = prev[key] || []
            return {
                ...prev,
                [key]: current.filter(i => i !== name)
            }
        })
    }

    const applyPreset = (preset: MenuPreset, dayIndex: number, categoryId: string, replace: boolean = true) => {
        if (isEventConcluded || event?.menu_locked) {
            if (isEventConcluded) alert("This event is over, so the menu cannot be changed.")
            else alert("The cafe has locked this menu, so it cannot be changed.")
            return
        }
        const key = getSessionKey(dayIndex, categoryId)
        const current = menuSelections[key] || []
        if (replace && current.length > 0 && !confirm(`Use ${preset.name}? It replaces the ${current.length} dishes you chose for this meal.`)) return
        const nextItems = replace ? [...preset.items] : Array.from(new Set([...current, ...preset.items]))
        
        setMenuSelections(prev => ({
            ...prev,
            [key]: nextItems
        }))
        toast(`${preset.name} added, ${preset.items.length} dishes`)
    }

    const clearActiveSessionItems = () => {
        if (!activeSession || isEventConcluded || event?.menu_locked) {
            if (isEventConcluded) alert("This event is over, so the menu cannot be changed.")
            else if (event?.menu_locked) alert("The cafe has locked this menu, so it cannot be changed.")
            return
        }
        if (!confirm("Remove all the dishes you chose for this meal?")) return
        const key = getSessionKey(activeSession.dayIndex, activeSession.categoryId)
        setMenuSelections(prev => ({ ...prev, [key]: [] }))
    }

    const toggleMenuItem = (item: string, station?: any) => {
        if (!activeSession || event?.menu_locked) {
            if (event?.menu_locked) alert("The cafe has locked this menu, so it cannot be changed.")
            return
        }
        const key = getSessionKey(activeSession.dayIndex, activeSession.categoryId)
        
        setMenuSelections(prev => {
            const current = prev[key] || []
            const isSelected = current.includes(item)

            // "Clients pick one": the new dish takes the place of the old one
            if (!isSelected && station?.selection_type === 'single_select') {
                const names = station.items.map((i: any) => i.name)
                return { ...prev, [key]: [...current.filter(i => !names.includes(i)), item] }
            }

            if (!isSelected && station && station.selection_type) {
                const match = station.selection_type.match(/\d+/)
                if (match) {
                    const limit = parseInt(match[0])
                    const stationItemNames = station.items.map((i: any) => i.name)
                    const currentlySelected = current.filter(name => stationItemNames.includes(name)).length
                    
                    if (currentlySelected >= limit) {
                        alert(`You can choose up to ${limit} from ${nice(station.name)}.`)
                        return prev
                    }
                }
            }

            return isSelected
                ? { ...prev, [key]: current.filter(i => i !== item) }
                : { ...prev, [key]: [...current, item] }
        })
    }

    // DOWNLOAD PDF: jsPDF implementation mapping Quotation layout
    const handleDownloadPDF = async () => {
        const doc = new jsPDF()
        let yPos = 20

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
                        const MAX_WIDTH = 400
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
                            resolve(canvas.toDataURL('image/jpeg', 0.8)) // Compress to JPEG for smaller PDF size
                        } else {
                            resolve('')
                        }
                    }
                    img.onerror = reject
                    img.src = URL.createObjectURL(blob)
                })

                if (base64Logo) {
                    // Add Logo: Scale with bounding box to maintain exact ratio matching "w-56 object-contain"
                    const reqWidth = 60
                    const imgProps = doc.getImageProperties(base64Logo)
                    const ratio = imgProps.height / imgProps.width
                    const reqHeight = reqWidth * ratio

                    const pageWidth = doc.internal.pageSize.getWidth()
                    doc.addImage(base64Logo, 'JPEG', (pageWidth - reqWidth) / 2, yPos, reqWidth, reqHeight)
                    yPos += reqHeight + 15
                }
            }
        } catch (error) {
            console.error("Failed to load logo for PDF", error)
        }

        // 2. Header Information
        const curDate = new Date().toLocaleDateString('en-GB').replace(/ /g, '-')
        const eventDateStr = new Date(event.event_date).toLocaleDateString('en-GB')

        let clientDisplayName = 'Client Name'
        if (event.clients) {
            clientDisplayName = event.clients.entity_name || event.clients.contact_person || 'Client'
        }

        doc.setFontSize(10)
        doc.setFont('helvetica', 'normal')
        doc.text('To,', 14, yPos)

        doc.setFont('helvetica', 'bold')
        doc.text(clientDisplayName, 22, yPos + 6)

        doc.setFont('helvetica', 'normal')
        doc.text(`Date: ${curDate}`, doc.internal.pageSize.getWidth() - 14, yPos, { align: 'right' })

        yPos += 15
        doc.setFontSize(14)
        doc.setFont('helvetica', 'bold')
        doc.text('CONFIRMED MENU SELECTION', doc.internal.pageSize.getWidth() / 2, yPos, { align: 'center' })

        yPos += 15
        doc.setFontSize(10)
        doc.setFont('helvetica', 'bold')
        doc.text(`Event Date : ${eventDateStr}`, 14, yPos)
        yPos += 10

        // Build item to station map
        const itemStationMap: Record<string, string> = {}
        menuData.forEach(cat => {
            cat.stations?.forEach((st: any) => {
                st.items?.forEach((it: any) => {
                    itemStationMap[it.name] = st.name
                })
            })
        })

        // 3. Render Tables natively using autoTable
        eventDays.forEach((dayLabel, dayIndex) => {
            const daySessions = Object.keys(sessionConfig).filter(k => k.startsWith(`${dayIndex}_`))
            if (daySessions.length === 0) return

            // Removed external Day Header logic. Now merging Day into the Table Header.

            daySessions.forEach(key => {
                const catId = key.split('_')[1]
                const cat = menuData.find(c => c.id === catId)
                const pax = sessionConfig[key]
                const items = menuSelections[key] || []

                if (!cat) return

                const groupedItems: Record<string, string[]> = {}
                items.forEach((item: string) => {
                    const station = itemStationMap[item] || 'OTHER'
                    if (!groupedItems[station]) groupedItems[station] = []
                    groupedItems[station].push(item)
                })

                let contentBody: any[] = []

                if (items.length === 0) {
                    contentBody.push([{ content: 'No items selected.', styles: { fontStyle: 'italic', textColor: [220, 38, 38], cellPadding: { top: 6, bottom: 6, left: 40 } } }])
                } else {
                    // Spacer at top
                    contentBody.push([{ content: '', styles: { cellPadding: 2 } }])

                    Object.entries(groupedItems).forEach(([station, items]) => {
                        if (station !== 'OTHER') {
                            contentBody.push([{ content: station.toUpperCase(), styles: { fontStyle: 'bold', textColor: [180, 83, 9], cellPadding: { top: 4, bottom: 1, left: 40 }, fontSize: 11, halign: 'left' } }]) // Amber color
                        }
                        const itemsStr = items.join('\n')
                        contentBody.push([{ content: itemsStr, styles: { fontStyle: 'bold', cellPadding: { top: 1, bottom: 6, left: 40 }, halign: 'left', fontSize: 10 } }])
                    })

                    // Spacer at bottom
                    contentBody.push([{ content: '', styles: { cellPadding: 2 } }])
                }

                if (yPos > doc.internal.pageSize.getHeight() - 40) {
                    doc.addPage()
                    yPos = 20
                }

                autoTable(doc, {
                    startY: yPos + 2,
                    head: [[`DAY ${dayIndex + 1} - ${dayLabel} -${cat.title}( ${pax} PAX )`]],
                    body: contentBody,
                    theme: 'plain', // Removes inner grid lines
                    tableLineColor: [0, 0, 0],
                    tableLineWidth: 0.1, // Outer border
                    styles: {
                        font: 'helvetica',
                        fontSize: 10,
                        textColor: [0, 0, 0],
                    },
                    headStyles: {
                        fillColor: [255, 255, 255],
                        textColor: [0, 0, 0],
                        fontStyle: 'bold',
                        halign: 'left',
                        valign: 'middle',
                        cellPadding: 4,
                        lineWidth: 0.1, // Only draws line for the header cell borders (bottom line!) 
                        lineColor: [0, 0, 0]
                    },
                    bodyStyles: {
                        halign: 'left',
                        valign: 'top',
                    },
                    columnStyles: {
                        0: { cellWidth: 'auto' }
                    },
                    margin: { left: 14, right: 14 },
                    didDrawPage: (data) => {
                        yPos = data.cursor ? data.cursor.y : yPos
                    }
                })

                // Add minor gap between sessions
                yPos += 8
            })

            // Add major gap between days
            yPos += 5
        })

        doc.save(`Menu_Selection_${event.event_code}.pdf`)
    }

    // Download Trigger Hook
    useEffect(() => {
        if (isPrint && !loading && menuData.length > 0 && event) {
            handleDownloadPDF()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPrint, loading, menuData, event])

    // The chosen meals in the order they are served
    const mealOrder = (key: string) => { const [d, c] = key.split('_'); return Number(d) * 1000 + menuData.findIndex(m => m.id === c) }
    const sessionKeys = Object.keys(sessionConfig)
        .filter(k => Number(k.split('_')[0]) < eventDays.length && menuData.some(m => m.id === k.split('_')[1]))
        .sort((a, b) => mealOrder(a) - mealOrder(b))

    const handleSubmit = async () => {
        setSubmitting(true)

        const sessions = sessionKeys.map(key => {
            const [dayIdx, categoryId] = key.split('_')
            return { dayIndex: parseInt(dayIdx), categoryId, pax: sessionConfig[key], items: menuSelections[key] || [] }
        }).filter(s => s.pax > 0)

        const saved = await fetch(`/api/client-menu/${id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessions })
        }).catch(() => null)
        const result = await saved?.json().catch(() => null)
        if (!saved?.ok || !result?.success) {
            setSubmitting(false)
            alert(result?.error || 'Your menu could not be saved. Please check your connection and try again.')
            return
        }

        // Generate PDF in memory for email attachment
        let pdfBase64 = ''
        try {
            const doc = new jsPDF()
            let yPos = 20

            // 1. Logo
            try {
                const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
                const response = await fetch(`${currentOrigin}/logo.png`)
                if (response.ok) {
                    const blob = await response.blob()
                    const base64Logo = await new Promise<string>((resolve, reject) => {
                        const img = new Image()
                        img.onload = () => {
                            const canvas = document.createElement('canvas')
                            const MAX_WIDTH = 400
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
                        const reqWidth = 60
                        const imgProps = doc.getImageProperties(base64Logo)
                        const ratio = imgProps.height / imgProps.width
                        const reqHeight = reqWidth * ratio
                        const pageWidth = doc.internal.pageSize.getWidth()
                        doc.addImage(base64Logo, 'JPEG', (pageWidth - reqWidth) / 2, yPos, reqWidth, reqHeight)
                        yPos += reqHeight + 15
                    }
                }
            } catch (e) {
                console.error("Failed to load logo for confirmation PDF", e)
            }

            // 2. Header
            const curDate = new Date().toLocaleDateString('en-GB').replace(/ /g, '-')
            const eventDateStr = new Date(event.event_date).toLocaleDateString('en-GB')
            const clientDisplayName = event.clients?.entity_name || event.clients?.contact_person || 'Client'

            doc.setFontSize(10)
            doc.setFont('helvetica', 'normal')
            doc.text('To,', 14, yPos)
            doc.setFont('helvetica', 'bold')
            doc.text(clientDisplayName, 22, yPos + 6)
            doc.setFont('helvetica', 'normal')
            doc.text(`Date: ${curDate}`, doc.internal.pageSize.getWidth() - 14, yPos, { align: 'right' })

            yPos += 15
            doc.setFontSize(14)
            doc.setFont('helvetica', 'bold')
            doc.text('CONFIRMED MENU SELECTION', doc.internal.pageSize.getWidth() / 2, yPos, { align: 'center' })

            yPos += 15
            doc.setFontSize(10)
            doc.setFont('helvetica', 'bold')
            doc.text(`Event Date : ${eventDateStr}`, 14, yPos)
            yPos += 10

            // Build item to station map
            const itemStationMap: Record<string, string> = {}
            menuData.forEach(cat => {
                cat.stations?.forEach((st: any) => {
                    st.items?.forEach((it: any) => {
                        itemStationMap[it.name] = st.name
                    })
                })
            })

            // 3. Render Tables
            eventDays.forEach((dayLabel, dayIndex) => {
                const daySessions = Object.keys(sessionConfig).filter(k => k.startsWith(`${dayIndex}_`))
                if (daySessions.length === 0) return

                daySessions.forEach(key => {
                    const catId = key.split('_')[1]
                    const cat = menuData.find(c => c.id === catId)
                    const pax = sessionConfig[key]
                    const items = menuSelections[key] || []

                    if (!cat) return

                    const groupedItems: Record<string, string[]> = {}
                    items.forEach((item: string) => {
                        const station = itemStationMap[item] || 'OTHER'
                        if (!groupedItems[station]) groupedItems[station] = []
                        groupedItems[station].push(item)
                    })

                    let contentBody: any[] = []

                    if (items.length === 0) {
                        contentBody.push([{ content: 'No items selected.', styles: { fontStyle: 'italic', textColor: [220, 38, 38], cellPadding: { top: 6, bottom: 6, left: 40 } } }])
                    } else {
                        contentBody.push([{ content: '', styles: { cellPadding: 2 } }])

                        Object.entries(groupedItems).forEach(([station, items]) => {
                            if (station !== 'OTHER') {
                                contentBody.push([{ content: station.toUpperCase(), styles: { fontStyle: 'bold', textColor: [180, 83, 9], cellPadding: { top: 4, bottom: 1, left: 40 }, fontSize: 11, halign: 'left' } }])
                            } else {
                                contentBody.push([{ content: 'CUSTOM REQUESTS', styles: { fontStyle: 'bold', textColor: [180, 83, 9], cellPadding: { top: 4, bottom: 1, left: 40 }, fontSize: 11, halign: 'left' } }])
                            }
                            const itemsStr = items.join('\n')
                            contentBody.push([{ content: itemsStr, styles: { fontStyle: 'bold', cellPadding: { top: 1, bottom: 6, left: 40 }, halign: 'left', fontSize: 10 } }])
                        })

                        contentBody.push([{ content: '', styles: { cellPadding: 2 } }])
                    }

                    if (yPos > doc.internal.pageSize.getHeight() - 40) {
                        doc.addPage()
                        yPos = 20
                    }

                    autoTable(doc, {
                        startY: yPos + 2,
                        head: [[`DAY ${dayIndex + 1} - ${dayLabel} - ${cat.title} (${pax} PAX)`]],
                        body: contentBody,
                        theme: 'plain',
                        tableLineColor: [0, 0, 0],
                        tableLineWidth: 0.1,
                        styles: {
                            font: 'helvetica',
                            fontSize: 10,
                            textColor: [0, 0, 0],
                        },
                        headStyles: {
                            fillColor: [255, 255, 255],
                            textColor: [0, 0, 0],
                            fontStyle: 'bold',
                            halign: 'left',
                            valign: 'middle',
                            cellPadding: 4,
                            lineWidth: 0.1,
                            lineColor: [0, 0, 0]
                        },
                        bodyStyles: {
                            halign: 'left',
                            valign: 'top',
                        },
                        columnStyles: {
                            0: { cellWidth: 'auto' }
                        },
                        margin: { left: 14, right: 14 },
                        didDrawPage: (data) => {
                            yPos = data.cursor ? data.cursor.y : yPos
                        }
                    })

                    yPos += 8
                })
            })

            const dataUri = doc.output('datauristring')
            pdfBase64 = dataUri.split(',')[1]
        } catch (e) {
            console.error("Error generating PDF in memory:", e)
        }

        // Call email API
        if (pdfBase64) {
            try {
                const mail = await fetch('/api/send-menu-confirmation', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ eventId: id, pdfBase64, confirmationToken: result.confirmationToken })
                })
                setEmailSent(mail.ok)
            } catch (e) {
                console.error("Error calling confirmation email API:", e)
            }
        }

        // Clear Cache
        localStorage.removeItem(`menu_config_${id}`)
        localStorage.removeItem(`menu_sels_${id}`)
        localStorage.removeItem(`menu_base_${id}`)

        setSubmitting(false)
        setLock('submitted')
        setSubmitted(true)
    }

    const catOf = (key: string) => menuData.find(c => c.id === key.split('_')[1])
    const mealOf = (key: string) => nice(catOf(key)?.title)
    const dayOf = (key: string) => eventDays[Number(key.split('_')[0])]
    // A banana leaf meal always has the same dishes, so there is nothing to choose (unless the cafe added a dish list)
    const isFixed = (key: string) => isBananaLeaf(catOf(key)?.title) && !(catOf(key)?.stations || []).some((st: any) => st.items.length > 0)
    const toChoose = sessionKeys.filter(k => !isFixed(k))
    const canChange = !isPreview && !isEventConcluded && !event?.menu_locked

    const openMeal = (key?: string) => {
        if (key) {
            const [d, c] = key.split('_')
            setActiveSession({ dayIndex: Number(d), categoryId: c })
            setStep(3)
        } else setStep(4)
        window.scrollTo(0, 0)
    }
    const back = (to: number) => { setStep(to); window.scrollTo(0, 0) }

    // PREVIEW MODE EMPTY STATE
    if (isPreview && !loading && !loadError && Object.keys(sessionConfig).length === 0) return (
        <Message title="No menu yet" text="The client has not chosen any meals so far.">
            <button onClick={() => window.history.length > 2 ? window.history.back() : window.close()} className={btn.secondary}>Go back</button>
        </Message>
    )
    if (loadError) return (
        <Message title="The menu did not open" text={loadError}>
            <button onClick={() => window.location.reload()} className={btn.primary}>Try again</button>
        </Message>
    )
    if (submitted && !isPreview) return <SuccessScreen eventId={id as string} lock={lock} emailSent={emailSent} />
    if (loading || !event) return <div className="min-h-dvh flex items-center justify-center text-gray-500">Loading the menu…</div>

    const activeKey = activeSession ? getSessionKey(activeSession.dayIndex, activeSession.categoryId) : ''
    const missingGuests = sessionKeys.find(k => !sessionConfig[k])
    const mealNames = [...new Set(sessionKeys.map(k => mealOf(k).toLowerCase()))]
    const emptyMeals = toChoose.filter(k => (menuSelections[k] || []).length === 0)

    return (
        <div className="min-h-dvh pb-40">
            <header className="bg-night text-white">
                <div className="max-w-3xl mx-auto px-4 py-3.5 flex items-center gap-3.5">
                    <img src="/logo-mark.png" alt="The Rameshwaram Cafe" className="h-13" />
                    <div className="min-w-0">
                        <h1 className="text-[17px] font-semibold leading-tight">{step === 3 && activeKey ? `${mealOf(activeKey)} for ${sessionConfig[activeKey] || 0}` : event.clients?.entity_name || 'Your event'}</h1>
                        <p className="text-sm text-[#bfd6ca]">{step === 3 && activeKey ? [event.clients?.entity_name, dayOf(activeKey)].filter(Boolean).join(', ') : [dateRange(event.event_date, event.end_date, 'long'), event.venue_name, event.city].filter(Boolean).join(', ')}</p>
                    </div>
                </div>
            </header>

            <main className="max-w-3xl mx-auto px-4 pt-5">
                {!isPreview && (
                    <div className="flex gap-2 mb-5" role="img" aria-label={`Step ${step === 1 ? 1 : step === 3 ? 2 : 3} of 3`}>
                        {[1, 3, 4].map(n => <i key={n} className={`h-1.5 flex-1 rounded-full ${step >= n ? 'bg-leaf-700' : 'bg-gray-300'}`} />)}
                    </div>
                )}

                {/* STEP 1: MEALS AND GUESTS */}
                {step === 1 && (
                    <>
                        <h2 className="text-[27px] font-bold leading-tight tracking-tight">Which meals should we serve?</h2>
                        <p className="mt-1.5 mb-4 text-base text-gray-500">Add a meal and tell us how many guests.</p>
                        {eventDays.map((day, dayIndex) => (
                            <section key={dayIndex} className="mb-5">
                                {eventDays.length > 1 && <h3 className="text-[17px] font-semibold mb-2">Day {dayIndex + 1} ({day})</h3>}
                                <div className="rounded-[14px] bg-white">
                                    {menuData.map(cat => {
                                        const key = getSessionKey(dayIndex, cat.id)
                                        const on = sessionConfig[key] !== undefined
                                        const round = 'h-11 w-11 flex items-center justify-center text-leaf-700 hover:bg-leaf-50 rounded-lg'
                                        return (
                                            <div key={cat.id} className="flex items-center justify-between gap-3 px-4 py-3.5 min-h-[76px] border-b border-gray-200 last:border-0">
                                                <div>
                                                    <p className="text-[17px] font-semibold">{nice(cat.title)}</p>
                                                    {on && <button onClick={() => toggleSession(dayIndex, cat.id)} className="text-sm text-gray-500 underline underline-offset-4 decoration-gray-300">Remove</button>}
                                                </div>
                                                {on ? (
                                                    <div className={`flex items-center rounded-xl border ${sessionConfig[key] ? 'border-gray-300' : 'border-red-500'}`}>
                                                        <button onClick={() => updatePax(dayIndex, cat.id, String((sessionConfig[key] || 0) - 10))} aria-label={`10 fewer guests for ${nice(cat.title)}`} className={round}><Minus size={18} /></button>
                                                        <input type="number" inputMode="numeric" min="0" aria-label={`Guests for ${nice(cat.title)}`} value={sessionConfig[key] || ''} placeholder="0" onChange={e => updatePax(dayIndex, cat.id, e.target.value)}
                                                            className="w-16 h-11 text-center text-lg font-bold outline-none bg-transparent [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                                        <button onClick={() => updatePax(dayIndex, cat.id, String((sessionConfig[key] || 0) + 10))} aria-label={`10 more guests for ${nice(cat.title)}`} className={round}><Plus size={18} /></button>
                                                    </div>
                                                ) : <button onClick={() => toggleSession(dayIndex, cat.id)} aria-label={`Add ${nice(cat.title)}`} className={`${btn.soft} h-11`}><Plus size={18} /> Add</button>}
                                            </div>
                                        )
                                    })}
                                </div>
                            </section>
                        ))}
                        <Footer note={sessionKeys.length === 0 ? 'Add at least one meal to go on.' : missingGuests ? `How many guests for ${mealOf(missingGuests).toLowerCase()}?` : `${sessionKeys.length} ${sessionKeys.length === 1 ? 'meal' : 'meals'}: ${mealNames.join(', ').replace(/, ([^,]*)$/, ' and $1')}`}>
                            <button onClick={() => openMeal(toChoose[0])} disabled={sessionKeys.length === 0 || !!missingGuests} className={`${btn.primary} h-12 px-6 text-base w-full sm:w-auto`}>{toChoose.length || !sessionKeys.length ? 'Choose dishes' : 'Check your menu'}</button>
                        </Footer>
                    </>
                )}

                {/* STEP 2: DISHES FOR ONE MEAL */}
                {step === 3 && activeSession && (() => {
                    const chosen = menuSelections[activeKey] || []
                    const cat = catOf(activeKey)
                    const title = (cat?.title || '').toUpperCase()
                    const counters = (cat?.stations || []).filter((st: any) => st.items.length > 0)
                    const fits = (p: MenuPreset) => p.mealCategory === 'ALL' || title.includes(p.mealCategory)
                    const packages = [...presets].sort((a, b) => Number(fits(b)) - Number(fits(a)))
                    const onMenu = new Set(counters.flatMap((st: any) => st.items.map((it: any) => it.name)))
                    const extra = chosen.filter(name => !onMenu.has(name))
                    const at = toChoose.indexOf(activeKey)
                    const next = toChoose[at + 1]

                    return (
                        <>
                            <button onClick={() => at > 0 ? openMeal(toChoose[at - 1]) : back(1)} className="flex items-center gap-2 h-11 lg:h-9 mb-1 font-medium text-gray-500 hover:text-ink"><ArrowLeft size={18} /> {at > 0 ? `${mealOf(toChoose[at - 1])}, ${dayOf(toChoose[at - 1])}` : 'Meals and guests'}</button>
                            {packages.length > 0 && (
                                <>
                                    <h2 className="text-[22px] font-bold tracking-tight">Start with a package</h2>
                                    <p className="text-gray-500 mb-3">Or choose each dish below. You can change anything.</p>
                                    <div className="flex gap-3 overflow-x-auto -mx-4 px-4 pb-2 mb-4">
                                        {packages.map(p => {
                                            const on = p.items.length > 0 && p.items.every(i => chosen.includes(i))
                                            return (
                                                <button key={p.id} onClick={() => !on && applyPreset(p, activeSession.dayIndex, activeSession.categoryId)} aria-pressed={on} title={p.items.join(', ')}
                                                    className={`w-56 shrink-0 rounded-[14px] p-4 text-left flex flex-col justify-between gap-1.5 ${on ? 'bg-leaf-700 text-white' : 'bg-white hover:bg-leaf-50'}`}>
                                                    <span className="text-base font-semibold leading-snug">{p.name}</span>
                                                    <span className={`flex items-center gap-1.5 text-sm ${on ? 'text-leaf-100' : 'text-gray-500'}`}>{on && <Check size={16} />}{p.items.length} dishes{on && ' added'}</span>
                                                </button>
                                            )
                                        })}
                                    </div>
                                </>
                            )}

                            {counters.length === 0 && <div className="rounded-[14px] bg-white p-5 mb-3.5"><h3 className="text-lg font-semibold">The dish list for this meal is not ready yet</h3><p className="text-gray-500 mt-1">Write the dishes you would like below, and the cafe will talk to you about them.</p></div>}

                            {counters.map((st: any) => {
                                const limit = st.selection_type === 'single_select' ? 1 : Number(st.selection_type?.match(/\d+/)?.[0]) || 0
                                return (
                                    <section key={st.id} className="rounded-[14px] bg-white px-4 sm:px-5 pt-4 pb-2 mb-3.5">
                                        <div className="flex items-baseline justify-between gap-3">
                                            <h3 className="text-lg font-semibold">{nice(st.name)}</h3>
                                            {limit > 0 && <span className="text-sm text-gray-500">{limit === 1 ? 'Choose one' : `Choose up to ${limit}`}</span>}
                                        </div>
                                        <div className="sm:grid sm:grid-cols-2 sm:gap-x-8">
                                            {st.items.map((it: any) => {
                                                const on = chosen.includes(it.name)
                                                return (
                                                    <button key={it.id} type="button" aria-pressed={on} onClick={() => toggleMenuItem(it.name, st)} className="w-full flex items-center gap-3.5 min-h-[50px] text-left text-base border-b border-gray-200 last:border-0">
                                                        <Tick on={on} round={limit === 1} /><span className={on ? 'font-semibold' : ''}>{it.name}</span>
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    </section>
                                )
                            })}

                            <section className="rounded-[14px] bg-white px-4 sm:px-5 py-4">
                                <h3 className="text-lg font-semibold">Anything else?</h3>
                                <p className="text-gray-500 mb-2.5">Ask for a dish that is not on the list.</p>
                                {extra.map(name => (
                                    <div key={name} className="flex items-center justify-between gap-3 min-h-[46px] border-b border-gray-200 text-base font-semibold">
                                        <span className="flex items-center gap-3.5"><Tick on />{name}</span>
                                        <button type="button" onClick={() => removeCustomItem(name)} aria-label={`Remove ${name}`} className="p-2 text-gray-500 hover:text-red-700"><X size={18} /></button>
                                    </div>
                                ))}
                                <div className="flex gap-2 mt-3">
                                    <input id="custom-item-input" type="text" aria-label="Name of the dish" placeholder="For example: tender coconut water" className={`${field} h-11 flex-1 min-w-0`}
                                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddCustomItem() } }} />
                                    <button type="button" onClick={handleAddCustomItem} className={`${btn.soft} h-11`}>Add</button>
                                </div>
                            </section>

                            <Footer note={<><b className="block font-semibold text-ink text-base">{chosen.length} {chosen.length === 1 ? 'dish' : 'dishes'} chosen</b>{chosen.length > 0 && <button onClick={clearActiveSessionItems} className="text-sm underline underline-offset-4 decoration-gray-300">Clear all</button>}</>} inline>
                                <button onClick={() => openMeal(next)} className={`${btn.primary} h-12 px-5 text-base`}>{next ? `Next: ${mealOf(next).toLowerCase()}${next.split('_')[0] !== activeKey.split('_')[0] ? `, ${dayOf(next)}` : ''}` : 'Check your menu'}</button>
                            </Footer>
                        </>
                    )
                })()}

                {/* STEP 3: CHECK AND SEND */}
                {step === 4 && (
                    <>
                        {canChange && toChoose.length > 0 && <button onClick={() => openMeal(toChoose[toChoose.length - 1])} className="flex items-center gap-2 h-11 lg:h-9 mb-1 font-medium text-gray-500 hover:text-ink"><ArrowLeft size={18} /> Dishes</button>}
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                            <h2 className="text-[27px] font-bold leading-tight tracking-tight">{isPreview ? 'Menu' : 'Check your menu'}</h2>
                            {isPreview && <button onClick={handleDownloadPDF} className={btn.secondary}><FileText size={17} /> Download PDF</button>}
                        </div>
                        {eventDays.map((day, dayIndex) => {
                            const meals = sessionKeys.filter(k => k.startsWith(`${dayIndex}_`))
                            if (meals.length === 0) return null
                            return (
                                <section key={dayIndex} className="mb-6">
                                    <h3 className="text-[17px] font-semibold mb-2">{eventDays.length > 1 ? `Day ${dayIndex + 1} (${day})` : day}</h3>
                                    {meals.map(key => {
                                        const chosen = menuSelections[key] || []
                                        const counters = (catOf(key)?.stations || []).map((st: any) => ({ name: nice(st.name), items: st.items.map((it: any) => it.name).filter((n: string) => chosen.includes(n)) })).filter((c: any) => c.items.length > 0)
                                        const known = new Set(counters.flatMap((c: any) => c.items))
                                        const extra = chosen.filter(n => !known.has(n))
                                        if (extra.length) counters.push({ name: 'Also asked for', items: extra })
                                        return (
                                            <div key={key} className="rounded-[14px] bg-white px-4 sm:px-5 py-4 mb-3">
                                                <div className="flex items-start justify-between gap-3">
                                                    <h4 className="text-lg font-semibold">{mealOf(key)} <span className="block sm:inline text-base font-normal text-gray-500">{sessionConfig[key] || 0} guests</span></h4>
                                                    {canChange && <button onClick={() => isFixed(key) ? back(1) : openMeal(key)} className={`${btn.quiet} -mr-3 -mt-1`}>Change</button>}
                                                </div>
                                                {chosen.length === 0 ? (isFixed(key) ? <p className="mt-1 text-gray-500">The traditional banana leaf meal, with all its dishes.</p> : <p className="mt-1 font-medium text-red-700">No dishes chosen yet</p>) : (
                                                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-4">
                                                        {counters.map((c: any) => <div key={c.name}><p className="font-semibold text-[#8a5220]">{c.name}</p>{c.items.map((n: string) => <p key={n} className="mt-0.5 leading-snug">{n}</p>)}</div>)}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                                </section>
                            )
                        })}
                        {canChange && (
                            <Footer note={emptyMeals.length > 0 ? `No dishes chosen for ${mealOf(emptyMeals[0]).toLowerCase()} yet.` : 'The cafe will send you a quotation for this menu.'}>
                                <button onClick={handleSubmit} disabled={submitting || !!missingGuests} className={`${btn.primary} h-12 px-6 text-base w-full sm:w-auto`}>{submitting ? 'Sending…' : 'Send menu to the cafe'}</button>
                            </Footer>
                        )}
                    </>
                )}
            </main>
        </div>
    )
}

// --- SUB-COMPONENTS ---

function Tick({ on, round = false }: { on: boolean; round?: boolean }) {
    return <span className={`h-[22px] w-[22px] shrink-0 border flex items-center justify-center ${round ? 'rounded-full' : 'rounded-md'} ${on ? 'bg-leaf-700 border-leaf-700 text-white' : 'border-gray-400'}`}>{on && <Check size={15} strokeWidth={3} />}</span>
}

function Footer({ note, children, inline = false }: { note: ReactNode; children: ReactNode; inline?: boolean }) {
    return (
        <div className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-gray-200 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
            <div className={`max-w-3xl mx-auto flex justify-between gap-x-5 gap-y-2.5 ${inline ? 'items-center' : 'flex-col sm:flex-row sm:items-center'}`}>
                <div className="text-gray-500">{note}</div>
                {children}
            </div>
        </div>
    )
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
    return (
        <div className="min-h-dvh bg-night flex flex-col items-center justify-center px-5 py-10 text-center">
            <img src="/logo-tight.png" alt="The Rameshwaram Cafe" className="w-36 mb-8" />
            <div className="w-full max-w-md rounded-2xl bg-white p-7">
                <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
                <p className="mt-2 mb-6 text-base text-gray-600">{text}</p>
                {children}
            </div>
        </div>
    )
}

const LOCK_MESSAGES: Record<Exclude<MenuLock, null>, { title: string; text: string }> = {
    submitted: { title: 'We have your menu', text: 'The cafe will check it and send you a quotation. To change something, call the cafe or ask for a change in your client account.' },
    admin: { title: 'This menu is locked', text: 'The cafe has locked this menu, so it cannot be changed here. Please call the cafe if you need a change.' },
    date: { title: 'Too close to the event', text: 'Your event is 2 days away or less, so the menu cannot be changed here. Please call the cafe.' },
    edit_requested: { title: 'We have your request', text: 'You can change the menu here as soon as the cafe says yes.' },
    closed: { title: 'This event is over', text: 'The menu is kept for you to look at, but it cannot be changed.' },
    cancelled: { title: 'This event was cancelled', text: 'The menu cannot be changed. Please call the cafe if this looks wrong.' },
}

function SuccessScreen({ eventId, lock, emailSent }: { eventId: string, lock: MenuLock, emailSent: boolean }) {
    const { title, text } = LOCK_MESSAGES[lock || 'submitted']
    return (
        <Message title={title} text={`${text}${emailSent ? ' We have also emailed you a copy.' : ''}`}>
            <a href={`/client-menu/${eventId}?preview=true&print=true`} target="_blank" className={btn.primary}><FileText size={17} /> Download your menu</a>
        </Message>
    )
}

export default function ClientMenuPage() {
    return (
        <Suspense fallback={<div className="min-h-dvh flex items-center justify-center text-gray-500">Loading the menu…</div>}>
            <ClientMenuContent />
        </Suspense>
    )
}
