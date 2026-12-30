'use client'
import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '@/app/lib/supabase'
import AppSidebar from '../components/AppSidebar'
import { useRouter } from 'next/navigation'
import { MenuPreset, fetchAllPresets, savePreset, deletePreset } from '@/app/lib/presets'
import { Search, Plus, X, Pencil, Trash2, Check } from 'lucide-react'
import { btn, field, tab, nice, toast, Empty } from '../components/ui'
import { mustSave, errorText, createSaveQueue } from '@/app/lib/saveCheck'

// --- TYPES ---
type Item = { id: string; name: string; station_id: string }
type Station = { id: string; name: string; selection_type: string; items: Item[]; category_id: string }
type Category = { id: string; title: string; default_price: number; stations: Station[] }

export default function MenuManager() {
    const router = useRouter()
    const queuePriceSave = useRef(createSaveQueue())
    const [activeTab, setActiveTab] = useState<'catalog' | 'presets'>('catalog')

    // Master Menu Catalog State
    const [categories, setCategories] = useState<Category[]>([])
    const [loading, setLoading] = useState(true)

    // Master Menu Inputs
    const [newCatTitle, setNewCatTitle] = useState('')
    const [newStationName, setNewStationName] = useState<Record<string, string>>({})
    const [newItemName, setNewItemName] = useState<Record<string, string>>({})

    // One-Click Menu Presets State
    const [presets, setPresets] = useState<MenuPreset[]>([])
    const [loadingPresets, setLoadingPresets] = useState(false)
    const [presetSearch, setPresetSearch] = useState('')
    const [presetCategoryFilter, setPresetCategoryFilter] = useState<string>('ALL')

    // Preset Edit / Create Modal State
    const [isPresetModalOpen, setIsPresetModalOpen] = useState(false)
    const [editingPreset, setEditingPreset] = useState<MenuPreset | null>(null)
    const [presetFormName, setPresetFormName] = useState('')
    const [presetFormDesc, setPresetFormDesc] = useState('')
    const [presetFormCategory, setPresetFormCategory] = useState<MenuPreset['mealCategory']>('ALL')
    const [presetFormItems, setPresetFormItems] = useState<string[]>([])
    const [itemSearchQuery, setItemSearchQuery] = useState('')
    const [savingPreset, setSavingPreset] = useState(false)
    const showToast = toast

    // What is open on screen
    const [openMealId, setOpenMealId] = useState<string | null>(null)
    const [search, setSearch] = useState('')
    const [addingMeal, setAddingMeal] = useState(false)
    const [addingTo, setAddingTo] = useState<string | null>(null) // counter id, or "new" for a new counter

    // --- FETCH DATA ---
    async function fetchMenu() {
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

        const { data: cats, error: catsError } = await supabase.from('menu_categories').select('*').order('sort_order', { ascending: true })
        const { data: stations, error: stationsError } = await supabase.from('menu_stations').select('*').order('sort_order', { ascending: true })
        const { data: items, error: itemsError } = await supabase.from('menu_items').select('*').order('name', { ascending: true })

        const loadError = catsError || stationsError || itemsError
        if (loadError) alert("Could not load the menu: " + loadError.message)

        if (cats && stations && items) {
            const fullMenu = cats.map(cat => ({
                ...cat,
                stations: stations
                    .filter(s => s.category_id === cat.id)
                    .map(st => ({
                        ...st,
                        items: items.filter(i => i.station_id === st.id)
                    }))
            }))
            setCategories(fullMenu)
        }
        setLoading(false)
    }

    async function loadPresets() {
        setLoadingPresets(true)
        try {
            const data = await fetchAllPresets()
            setPresets(data)
        } catch (e) {
            console.error('Error loading presets:', e)
        } finally {
            setLoadingPresets(false)
        }
    }

    useEffect(() => {
        fetchMenu()
        loadPresets()
    }, [])

    // --- CATALOG ACTIONS ---
    const handleAddCategory = async () => {
        if (!newCatTitle.trim()) return
        const { error } = await supabase.from('menu_categories').insert({ title: newCatTitle, default_price: 0 })
        if (error) alert(error.message)
        else { setNewCatTitle(''); setAddingMeal(false); fetchMenu() }
    }

    const handleDeleteCategory = async (id: string) => {
        if (!confirm("Delete this meal with all its counters and dishes? This cannot be undone.")) return

        const { error } = await supabase.rpc('delete_menu_category', { category_uuid: id })
        if (error) {
            alert("The meal was not deleted: " + error.message)
            return
        }

        fetchMenu()
    }

    const handleUpdatePrice = async (id: string, price: string) => {
        const val = parseFloat(price) || 0
        setCategories(prev => prev.map(c => c.id === id ? { ...c, default_price: val } : c))
        try {
            await queuePriceSave.current(() => mustSave(supabase.from('menu_categories').update({ default_price: val }).eq('id', id).select('id')))
        } catch (e) {
            alert("The price was not saved: " + errorText(e))
            fetchMenu()
        }
    }

    const handleAddStation = async (catId: string) => {
        const name = newStationName[catId]
        if (!name?.trim()) return
        const { error } = await supabase.from('menu_stations').insert({ category_id: catId, name: name, selection_type: 'multi_select' })
        if (error) alert(error.message)
        else { setNewStationName(prev => ({ ...prev, [catId]: '' })); setAddingTo(null); fetchMenu() }
    }

    const handleDeleteStation = async (id: string) => {
        if (!confirm("Delete this counter and its dishes?")) return

        try {
            // A station can be empty, so only an error counts here
            const { error } = await supabase.from('menu_items').delete().eq('station_id', id)
            if (error) throw new Error(error.message)
            await mustSave(supabase.from('menu_stations').delete().eq('id', id).select('id'))
        } catch (e) {
            alert("The counter was not deleted: " + errorText(e))
        }
        fetchMenu()
    }

    const pickLimit = (station: Station) => station.selection_type === 'single_select' ? 1 : Number(station.selection_type?.match(/\d+/)?.[0]) || 0

    const changePickLimit = async (station: Station, limit: number) => {
        const newType = limit === 0 ? 'multi_select' : limit === 1 ? 'single_select' : `Select up to ${limit}`
        setCategories(prev => prev.map(c => ({
            ...c,
            stations: c.stations.map(s => s.id === station.id ? { ...s, selection_type: newType } : s)
        })))
        try {
            await mustSave(supabase.from('menu_stations').update({ selection_type: newType }).eq('id', station.id).select('id'))
        } catch (e) {
            alert("The counter was not changed: " + errorText(e))
            fetchMenu()
        }
    }

    const handleAddItem = async (stationId: string) => {
        const name = newItemName[stationId]
        if (!name?.trim()) return
        const { error } = await supabase.from('menu_items').insert({ station_id: stationId, name: name })
        if (error) alert(error.message)
        else { setNewItemName(prev => ({ ...prev, [stationId]: '' })); fetchMenu() }
    }

    const handleDeleteItem = async (itemId: string, name: string) => {
        if (!confirm(`Remove ${name} from the menu?`)) return
        try {
            await mustSave(supabase.from('menu_items').delete().eq('id', itemId).select('id'))
        } catch (e) {
            alert("The dish was not deleted: " + errorText(e))
        }
        fetchMenu()
    }

    // --- PRESETS ACTIONS ---
    const openCreatePresetModal = () => {
        setEditingPreset(null)
        setPresetFormName('')
        setPresetFormDesc('')
        setPresetFormCategory('ALL')
        setPresetFormItems([])
        setItemSearchQuery('')
        setIsPresetModalOpen(true)
    }

    const openEditPresetModal = (preset: MenuPreset) => {
        setEditingPreset(preset)
        setPresetFormName(preset.name)
        setPresetFormDesc(preset.description || '')
        setPresetFormCategory(preset.mealCategory || 'ALL')
        setPresetFormItems([...preset.items])
        setItemSearchQuery('')
        setIsPresetModalOpen(true)
    }

    const handleToggleItemInPreset = (itemName: string) => {
        setPresetFormItems(prev => 
            prev.includes(itemName)
                ? prev.filter(i => i !== itemName)
                : [...prev, itemName]
        )
    }

    const handleSelectAllInStation = (items: Item[]) => {
        const itemNames = items.map(i => i.name)
        const allIncluded = itemNames.every(name => presetFormItems.includes(name))

        if (allIncluded) {
            // Uncheck all in this station
            setPresetFormItems(prev => prev.filter(i => !itemNames.includes(i)))
        } else {
            // Check all in this station
            setPresetFormItems(prev => Array.from(new Set([...prev, ...itemNames])))
        }
    }

    const handleSavePreset = async () => {
        if (!presetFormName.trim()) {
            alert('Please enter a package name ')
            return
        }
        if (presetFormItems.length === 0) {
            alert('Please select at least 1 menu item for this package.')
            return
        }

        setSavingPreset(true)
        try {
            await savePreset({
                id: editingPreset?.id,
                name: presetFormName.trim(),
                description: presetFormDesc.trim(),
                mealCategory: presetFormCategory,
                items: presetFormItems,
                isCustom: editingPreset ? editingPreset.isCustom : true,
                sortOrder: editingPreset ? editingPreset.sortOrder : presets.length + 1,
            })
            await loadPresets()
            setIsPresetModalOpen(false)
            showToast(`${presetFormName.trim()} saved`)
        } catch (e: any) {
            alert('The package was not saved: ' + (e.message || 'Unknown error'))
        } finally {
            setSavingPreset(false)
        }
    }

    const handleDeletePreset = async (preset: MenuPreset) => {
        if (!confirm(`Delete the package ${preset.name}? Clients will not be able to choose it any more.`)) return
        try {
            await deletePreset(preset.id)
            await loadPresets()
            showToast(`${preset.name} deleted`)
        } catch (e: any) {
            alert('The package was not deleted: ' + (e.message || 'Unknown error'))
        }
    }

    // Filtered presets for display
    const filteredPresets = useMemo(() => {
        return presets.filter(p => {
            const matchesCat = presetCategoryFilter === 'ALL' || p.mealCategory === presetCategoryFilter
            const matchesSearch = !presetSearch.trim() || 
                p.name.toLowerCase().includes(presetSearch.toLowerCase()) ||
                (p.description && p.description.toLowerCase().includes(presetSearch.toLowerCase())) ||
                p.items.some(i => i.toLowerCase().includes(presetSearch.toLowerCase()))
            return matchesCat && matchesSearch
        })
    }, [presets, presetCategoryFilter, presetSearch])

    const dishCount = (c: Category) => c.stations.reduce((n, st) => n + st.items.length, 0)
    const openMeal = categories.find(c => c.id === openMealId) || categories[0]
    const q = search.trim().toLowerCase()
    const matches = (name: string) => name.toLowerCase().includes(q)
    // While searching, show every meal that has the dish
    const shownMeals = q ? categories.filter(c => c.stations.some(st => st.items.some(it => matches(it.name)))) : openMeal ? [openMeal] : []
    const presetMeals = { ALL: 'Any meal', BREAKFAST: 'Breakfast', LUNCH: 'Lunch', 'HI-TEA': 'Hi-Tea', DINNER: 'Dinner', MEALS: 'Meals' } as Record<string, string>
    const small = 'h-9 w-9 tap flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-ink'

    return (
        <div className="flex h-dvh">
            <AppSidebar />
            <main className="flex-1 min-w-0 overflow-y-auto">
                <div className="max-w-[1500px] mx-auto px-4 lg:px-8 pt-[74px] lg:pt-7 pb-28 lg:pb-14">

                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h1 className="text-2xl lg:text-[30px] font-bold tracking-tight">Menu</h1>
                        <div className="flex gap-3 w-full sm:w-auto">
                            <label className="relative flex-1 sm:w-64">
                                <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                                <input value={activeTab === 'catalog' ? search : presetSearch} onChange={e => activeTab === 'catalog' ? setSearch(e.target.value) : setPresetSearch(e.target.value)}
                                    placeholder={activeTab === 'catalog' ? 'Find a dish' : 'Find a package or dish'} className={`${field} w-full pl-9`} />
                            </label>
                            {activeTab === 'catalog'
                                ? <button onClick={() => setAddingMeal(true)} className={btn.secondary}><Plus size={18} /> Add a meal</button>
                                : <button onClick={openCreatePresetModal} className={btn.primary}><Plus size={18} /> New package</button>}
                        </div>
                    </div>

                    <div className="flex gap-1 mt-4 mb-4">
                        <button onClick={() => setActiveTab('catalog')} className={tab(activeTab === 'catalog')}>Dishes</button>
                        <button onClick={() => setActiveTab('presets')} className={tab(activeTab === 'presets')}>Ready-made packages {presets.length || ''}</button>
                    </div>

                    {/* DISHES */}
                    {activeTab === 'catalog' && (
                        <>
                            {addingMeal && (
                                <form onSubmit={e => { e.preventDefault(); handleAddCategory() }} className="rounded-[14px] bg-white p-4 mb-4 flex flex-wrap gap-2.5">
                                    <input autoFocus aria-label="Name of the meal" className={`${field} flex-1 min-w-48`} placeholder="Name of the meal, for example Dinner" value={newCatTitle} onChange={e => setNewCatTitle(e.target.value)} />
                                    <button className={btn.primary}>Add meal</button>
                                    <button type="button" onClick={() => { setAddingMeal(false); setNewCatTitle('') }} className={btn.secondary}>Cancel</button>
                                </form>
                            )}
                            {loading && categories.length === 0 ? (
                                <div className="rounded-[14px] bg-white py-14 text-center text-gray-500">Loading the menu…</div>
                            ) : categories.length === 0 ? (
                                <div className="rounded-[14px] bg-white"><Empty title="The menu is empty">Press Add a meal to start, for example Breakfast.</Empty></div>
                            ) : (
                                <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 lg:items-start">
                                    {!q && (
                                        <nav className="flex lg:flex-col gap-1.5 overflow-x-auto lg:w-56 shrink-0 -mx-4 px-4 lg:mx-0 lg:px-0">
                                            {categories.map(c => {
                                                const on = c.id === openMeal?.id
                                                return (
                                                    <button key={c.id} onClick={() => { setOpenMealId(c.id); setAddingTo(null) }} className={`shrink-0 flex items-center justify-between gap-5 rounded-xl px-4 py-3 text-left transition-colors ${on ? 'bg-leaf-700 text-white' : 'hover:bg-white bg-white/60 lg:bg-transparent'}`}>
                                                        <span><span className="block text-[17px] font-semibold leading-tight">{nice(c.title)}</span><span className={`text-sm ${on ? 'text-leaf-100' : 'text-gray-500'}`}>{dishCount(c) || 'No'} dishes</span></span>
                                                        <span className="font-semibold">₹{c.default_price}</span>
                                                    </button>
                                                )
                                            })}
                                        </nav>
                                    )}
                                    <div className="flex-1 min-w-0 space-y-4">
                                        {q && shownMeals.length === 0 && <div className="rounded-[14px] bg-white"><Empty title={`No dish called “${search}”`} /></div>}
                                        {shownMeals.map(cat => (
                                            <section key={cat.id} className="rounded-[14px] bg-white px-4 sm:px-6 py-5">
                                                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                                                    <h2 className="text-[22px] font-semibold">{nice(cat.title)}</h2>
                                                    <div className="flex items-center gap-2">
                                                        <label className="flex items-center gap-2.5 text-gray-500">Price per plate
                                                            <span className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink font-semibold">₹</span><input inputMode="numeric" type="number" min="0" className={`${field} w-28 pl-7 font-semibold`} value={cat.default_price} onChange={e => handleUpdatePrice(cat.id, e.target.value)} /></span>
                                                        </label>
                                                        <button onClick={() => handleDeleteCategory(cat.id)} className={`${small} hover:!text-red-700`} title="Delete this meal" aria-label={`Delete ${nice(cat.title)}`}><Trash2 size={18} /></button>
                                                    </div>
                                                </div>

                                                {cat.stations.length === 0 && addingTo !== 'new' && <p className="py-8 text-gray-500">No dishes yet. Add a counter first, for example Rice or Sweets, then add its dishes.</p>}
                                                {cat.stations.filter(st => !q || st.items.some(it => matches(it.name))).map(st => (
                                                    <div key={st.id} className="grid sm:grid-cols-[180px_1fr] gap-x-5 gap-y-2 py-4 border-b border-gray-200">
                                                        <div>
                                                            <div className="flex items-start justify-between gap-1">
                                                                <h3 className="font-semibold text-base text-[#8a5220]">{nice(st.name)}</h3>
                                                                <button onClick={() => handleDeleteStation(st.id)} title="Delete this counter" aria-label={`Delete ${nice(st.name)}`} className="tap p-1 max-lg:-my-2.5 max-lg:-mr-2.5 lg:-mt-0.5 text-gray-400 hover:text-red-700"><X size={16} /></button>
                                                            </div>
                                                            <select value={pickLimit(st)} onChange={e => changePickLimit(st, Number(e.target.value))} aria-label={`How many dishes clients can pick from ${nice(st.name)}`} className="max-lg:min-h-11 -ml-1 text-sm text-gray-500 bg-transparent hover:text-ink cursor-pointer">
                                                                {[...new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, pickLimit(st)])].map(n => <option key={n} value={n}>{n === 0 ? 'Clients pick any' : n === 1 ? 'Clients pick one' : `Clients pick up to ${n}`}</option>)}
                                                            </select>
                                                        </div>
                                                        <div className="grid grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3 gap-x-5 gap-y-1 content-start">
                                                            {st.items.filter(it => !q || matches(it.name)).map(it => (
                                                                <div key={it.id} className="group flex items-center justify-between gap-2 min-h-8">
                                                                    <span>{it.name}</span>
                                                                    <button onClick={() => handleDeleteItem(it.id, it.name)} title={`Remove ${it.name}`} aria-label={`Remove ${it.name}`} className="tap max-lg:-mr-2.5 p-1 text-gray-400 hover:text-red-700 focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"><X size={16} /></button>
                                                                </div>
                                                            ))}
                                                            {addingTo === st.id ? (
                                                                <form onSubmit={e => { e.preventDefault(); handleAddItem(st.id) }} className="flex gap-2 col-span-full mt-1">
                                                                    <input autoFocus aria-label="Name of the dish" className={`${field} flex-1 min-w-0 max-w-sm`} placeholder="Name of the dish" value={newItemName[st.id] || ''} onChange={e => setNewItemName(prev => ({ ...prev, [st.id]: e.target.value }))} />
                                                                    <button className={btn.primary}>Add</button>
                                                                    <button type="button" onClick={() => setAddingTo(null)} className={btn.secondary}>Done</button>
                                                                </form>
                                                            ) : <button onClick={() => setAddingTo(st.id)} className="flex items-center gap-1.5 min-h-11 lg:min-h-8 font-semibold text-leaf-700 hover:underline underline-offset-4"><Plus size={16} /> Add dish</button>}
                                                        </div>
                                                    </div>
                                                ))}
                                                {!q && (addingTo === 'new' ? (
                                                    <form onSubmit={e => { e.preventDefault(); handleAddStation(cat.id) }} className="flex flex-wrap gap-2 mt-5">
                                                        <input autoFocus aria-label="Name of the counter" className={`${field} flex-1 min-w-48 max-w-sm`} placeholder="Name of the counter, for example Sweets" value={newStationName[cat.id] || ''} onChange={e => setNewStationName(prev => ({ ...prev, [cat.id]: e.target.value }))} />
                                                        <button className={btn.primary}>Add counter</button>
                                                        <button type="button" onClick={() => setAddingTo(null)} className={btn.secondary}>Cancel</button>
                                                    </form>
                                                ) : <button onClick={() => setAddingTo('new')} className={`${btn.soft} mt-5`}><Plus size={17} /> Add a counter</button>)}
                                            </section>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {/* PACKAGES */}
                    {activeTab === 'presets' && (
                        <>
                            <p className="text-gray-500 mb-3">Clients can choose a package to fill in all its dishes at once.</p>
                            <div className="flex gap-1 overflow-x-auto mb-3">
                                {Object.entries(presetMeals).map(([id, label]) => (
                                    <button key={id} onClick={() => setPresetCategoryFilter(id)} className={`h-9 min-h-11 lg:min-h-0 px-3 text-[14.5px] whitespace-nowrap border-b-2 ${presetCategoryFilter === id ? 'border-leaf-700 font-semibold' : 'border-transparent text-gray-500 hover:text-ink'}`}>{id === 'ALL' ? 'All' : label}</button>
                                ))}
                            </div>
                            <div className="rounded-[14px] bg-white">
                                {loadingPresets && presets.length === 0 ? <p className="py-14 text-center text-gray-500">Loading packages…</p>
                                    : filteredPresets.length === 0 ? <Empty title="No packages here">{presetSearch ? 'Try another word.' : 'Press New package to make one.'}</Empty>
                                    : filteredPresets.map(p => (
                                        <div key={p.id} className="flex items-start gap-4 px-5 py-4 border-b border-gray-200 last:border-0">
                                            <div className="min-w-0 flex-1">
                                                <h3 className="text-[17px] font-semibold">{p.name} <span className="text-sm font-normal text-gray-500">{presetMeals[p.mealCategory] || nice(p.mealCategory)}, {p.items.length} dishes</span></h3>
                                                <p className="text-gray-500 mt-0.5">{p.items.join(', ')}</p>
                                            </div>
                                            <button onClick={() => openEditPresetModal(p)} className={btn.secondary}><Pencil size={16} /> Edit</button>
                                            <button onClick={() => handleDeletePreset(p)} title="Delete this package" aria-label={`Delete ${p.name}`} className={`${small} -ml-2 mt-0.5 hover:!text-red-700`}><Trash2 size={18} /></button>
                                        </div>
                                    ))}
                            </div>
                        </>
                    )}
                </div>
            </main>

            {/* CREATE / EDIT PACKAGE */}
            {isPresetModalOpen && (
                <div className="sheet fixed inset-0 bg-night/50 z-[60] flex items-center justify-center p-2 sm:p-4">
                    <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl max-h-[96dvh] flex flex-col overflow-hidden">
                        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
                            <h2 className="text-lg font-semibold">{editingPreset ? 'Edit package' : 'New package'}</h2>
                            <button onClick={() => setIsPresetModalOpen(false)} aria-label="Close" className={small}><X size={20} /></button>
                        </div>
                        <div className="p-5 overflow-y-auto flex-1 space-y-4">
                            <div className="grid sm:grid-cols-[1fr_180px] gap-4">
                                <label className="text-sm font-medium">Name
                                    <input className={`${field} w-full mt-1`} placeholder="For example: Royal breakfast" value={presetFormName} onChange={e => setPresetFormName(e.target.value)} autoFocus />
                                </label>
                                <label className="text-sm font-medium">For which meal
                                    <select className={`${field} w-full mt-1`} value={presetFormCategory} onChange={e => setPresetFormCategory(e.target.value as any)}>
                                        {Object.entries(presetMeals).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                                    </select>
                                </label>
                            </div>
                            <label className="block text-sm font-medium">Short description for clients
                                <input className={`${field} w-full mt-1`} placeholder="For example: idli, vada, dosa and filter coffee" value={presetFormDesc} onChange={e => setPresetFormDesc(e.target.value)} />
                            </label>
                            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                                <h3 className="font-semibold text-base">Dishes in this package</h3>
                                <div className="flex items-center gap-2">
                                    {presetFormItems.length > 0 && <button type="button" onClick={() => setPresetFormItems([])} className={btn.quiet}>Clear all</button>}
                                    <input placeholder="Find a dish" aria-label="Find a dish" value={itemSearchQuery} onChange={e => setItemSearchQuery(e.target.value)} className={`${field} w-44`} />
                                </div>
                            </div>
                            {categories.length === 0 && <p className="text-gray-500">Add dishes to the menu first.</p>}
                            {categories.map(cat => {
                                const query = itemSearchQuery.trim().toLowerCase()
                                const counters = cat.stations.map(st => ({ st, items: st.items.filter(it => !query || it.name.toLowerCase().includes(query) || st.name.toLowerCase().includes(query)) })).filter(c => c.items.length > 0)
                                if (counters.length === 0) return null
                                return (
                                    <div key={cat.id}>
                                        <h4 className="font-semibold text-base border-b border-gray-200 pb-1.5">{nice(cat.title)}</h4>
                                        {counters.map(({ st, items }) => (
                                            <div key={st.id} className="py-3">
                                                <div className="flex items-center justify-between">
                                                    <span className="font-semibold text-[#8a5220]">{nice(st.name)}</span>
                                                    <button type="button" onClick={() => handleSelectAllInStation(items)} className="max-lg:min-h-10 max-lg:pl-4 text-sm font-semibold text-leaf-700 hover:underline">{items.every(i => presetFormItems.includes(i.name)) ? 'Clear these' : 'Choose all'}</button>
                                                </div>
                                                <div className="grid sm:grid-cols-2 gap-x-5">
                                                    {items.map(item => {
                                                        const on = presetFormItems.includes(item.name)
                                                        return (
                                                            <button key={item.id} type="button" aria-pressed={on} onClick={() => handleToggleItemInPreset(item.name)} className="flex items-center gap-2.5 min-h-11 lg:min-h-9 text-left">
                                                                <span className={`h-5 w-5 shrink-0 rounded-md border flex items-center justify-center ${on ? 'bg-leaf-700 border-leaf-700 text-white' : 'border-gray-300'}`}>{on && <Check size={14} strokeWidth={3} />}</span>{item.name}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )
                            })}
                        </div>
                        <div className="px-5 py-4 border-t border-gray-200 flex items-center justify-between gap-3">
                            <span className="font-medium">{presetFormItems.length} dishes chosen</span>
                            <div className="flex gap-2.5">
                                <button type="button" onClick={() => setIsPresetModalOpen(false)} className={btn.secondary}>Cancel</button>
                                <button type="button" onClick={handleSavePreset} disabled={savingPreset} className={btn.primary}>{savingPreset ? 'Saving…' : 'Save package'}</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
