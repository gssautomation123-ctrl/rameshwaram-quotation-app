import { supabase } from './supabase'
import { recordActivity, mustSave, errorText } from './saveCheck'

export interface QuotationSnapshot {
  event: {
    startDate: string
    endDate: string
    eventType: 'B2B' | 'B2C' | string
    eventSize: 'Small' | 'Large' | string
    venueName: string
    fullAddress: string
    city: string
    state: string
    venueZipcode?: string
    googleMapsLink: string
    pocName: string
    pocMobile: string
    pocEmail: string
  }
  client: {
    clientName: string
    clientGst: string
    clientContact: string
    clientMobile: string
    clientEmail: string
    clientAddress?: string
    clientCity?: string
    clientState?: string
  }
  selections: Array<{
    id?: string
    category_id?: string | null
    category_title: string
    pax: number
    price_per_plate: number
    selected_items: string[]
    order_index?: number
  }>
  terms: Array<{
    id: string
    text: string
    selected: boolean
  }>
  annexure_c?: {
    enabled: boolean
    rows: Array<{
      id: string
      meal: string
      timings: string
      charges: string
    }>
  }
  financials: {
    grandTotal: number
    gst: number
    finalAmount: number
  }
}

export interface QuotationVersion {
  id: string
  eventId: string
  versionNumber: number
  actorName: string
  reason: string
  changesSummary?: string
  snapshot: QuotationSnapshot
  createdAt: string
}

// Read only: versions used to be stored in the browser before the database table existed
const STORAGE_PREFIX = 'quotation_versions_'

/**
 * Generate a short human-readable summary of differences between two snapshots
 */
export function generateDiffSummary(oldSnap?: QuotationSnapshot | null, newSnap?: QuotationSnapshot | null): string {
  if (!oldSnap) return 'Initial quotation created'
  if (!newSnap) return 'Snapshot updated'

  const changes: string[] = []

  // Compare financials & pax
  const oldPax = oldSnap.selections.reduce((sum, s) => sum + (s.pax || 0), 0)
  const newPax = newSnap.selections.reduce((sum, s) => sum + (s.pax || 0), 0)
  if (oldPax !== newPax) {
    changes.push(`PAX: ${oldPax} → ${newPax}`)
  }

  if (oldSnap.financials.finalAmount !== newSnap.financials.finalAmount) {
    changes.push(`Total: ₹${Math.round(oldSnap.financials.finalAmount).toLocaleString('en-IN')} → ₹${Math.round(newSnap.financials.finalAmount).toLocaleString('en-IN')}`)
  }

  // Compare dates
  if (oldSnap.event.startDate !== newSnap.event.startDate || oldSnap.event.endDate !== newSnap.event.endDate) {
    changes.push(`Dates: ${oldSnap.event.startDate || 'N/A'} → ${newSnap.event.startDate || 'N/A'}`)
  }

  // Compare venue
  if (oldSnap.event.venueName !== newSnap.event.venueName || oldSnap.event.city !== newSnap.event.city) {
    changes.push(`Venue: ${newSnap.event.venueName || newSnap.event.city || 'Updated'}`)
  }

  // Compare selections count / meal types
  const oldMeals = oldSnap.selections.map(s => s.category_title).join(', ')
  const newMeals = newSnap.selections.map(s => s.category_title).join(', ')
  if (oldMeals !== newMeals) {
    changes.push(`Meals: ${newMeals}`)
  }

  return changes.length > 0 ? changes.join(' | ') : 'General updates & saved changes'
}

/**
 * Save a new Quotation Version snapshot
 */
export async function saveQuotationVersion(params: {
  eventId: string
  actorName: string
  reason: string
  snapshot: QuotationSnapshot
  changesSummary?: string
  eventCode?: string
  clientName?: string
  districtState?: string
}): Promise<QuotationVersion> {
  const { eventId, actorName, reason, snapshot, eventCode, clientName, districtState } = params
  const existing = await getQuotationVersions(eventId)
  const nextVersionNumber = existing.length > 0 ? Math.max(...existing.map(v => v.versionNumber)) + 1 : 1

  const summary = params.changesSummary || (existing.length > 0 ? generateDiffSummary(existing[0].snapshot, snapshot) : 'Initial quotation version')
  const timestamp = new Date().toISOString()
  const versionId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `v_${Date.now()}`

  const newVersion: QuotationVersion = {
    id: versionId,
    eventId,
    versionNumber: nextVersionNumber,
    actorName: actorName || 'Admin',
    reason: reason.trim() || `Saved revision v${nextVersionNumber}`,
    changesSummary: summary,
    snapshot,
    createdAt: timestamp,
  }

  // 1. Save to the database. Without that the version does not exist for anyone else.
  const { error } = await supabase.from('quotation_versions').insert([{
    id: versionId,
    event_id: eventId,
    version_number: nextVersionNumber,
    actor_name: newVersion.actorName,
    reason: newVersion.reason,
    changes_summary: newVersion.changesSummary,
    snapshot: snapshot,
    created_at: timestamp,
  }])
  if (error) throw new Error('The version history could not be saved: ' + error.message)

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('quotation_version_saved', { detail: newVersion }))
  }

  // 2. Log to Activity Logs
  await recordActivity({
      actorName: newVersion.actorName,
      clientName: clientName || snapshot.client.clientName || 'Client',
      action: `Saved Quote v${nextVersionNumber}`,
      districtState: districtState || [snapshot.event.city, snapshot.event.state].filter(Boolean).join(', ') || 'Karnataka',
      eventStartDate: snapshot.event.startDate,
      eventCode: eventCode || 'EVENT',
      details: `v${nextVersionNumber} created. Reason: ${newVersion.reason}${newVersion.changesSummary ? ` (${newVersion.changesSummary})` : ''}`,
  })

  return newVersion
}

/**
 * Fetch all versions for a quotation
 */
export async function getQuotationVersions(eventId: string): Promise<QuotationVersion[]> {
  // A failed read must not look like "no versions yet", or numbering would start again at 1
  const { data, error } = await supabase
    .from('quotation_versions')
    .select('*')
    .eq('event_id', eventId)
    .order('version_number', { ascending: false })

  if (error) throw new Error('Could not load the version history: ' + error.message)

  const dbVersions: QuotationVersion[] = (data || []).map((d: any) => ({
    id: d.id,
    eventId: d.event_id,
    versionNumber: d.version_number,
    actorName: d.actor_name,
    reason: d.reason,
    changesSummary: d.changes_summary,
    snapshot: typeof d.snapshot === 'string' ? JSON.parse(d.snapshot) : d.snapshot,
    createdAt: d.created_at,
  }))

  // Older versions were only kept in the browser, so show those too
  let localVersions: QuotationVersion[] = []
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${eventId}`)
      if (raw) {
        localVersions = JSON.parse(raw)
      }
    } catch (e) {
      console.error('Error parsing local quotation versions:', e)
    }
  }

  // Deduplicate by versionNumber or ID
  const map = new Map<number, QuotationVersion>()
  localVersions.forEach(v => map.set(v.versionNumber, v))
  dbVersions.forEach(v => map.set(v.versionNumber, v))

  const merged = Array.from(map.values()).sort((a, b) => b.versionNumber - a.versionNumber)
  return merged
}

/**
 * Restore an older Quotation Version
 */
export async function restoreQuotationVersion(params: {
  eventId: string
  targetVersion: QuotationVersion
  actorName: string
  reason: string
  eventCode?: string
  districtState?: string
}): Promise<QuotationVersion> {
  const { eventId, targetVersion, actorName, reason, eventCode, districtState } = params
  const snap = targetVersion.snapshot

  // 1. Read what is there now, to put it back if anything goes wrong
  const { data: oldEvent, error: oldEventError } = await supabase.from('events').select('*').eq('id', eventId).single()
  if (oldEventError || !oldEvent) throw new Error(oldEventError?.message || 'Event not found')
  const { data: oldRows, error: oldRowsError } = await supabase.from('menu_selections').select('*').eq('event_id', eventId)
  if (oldRowsError) throw new Error(oldRowsError.message)
  const { data: categories, error: categoriesError } = await supabase.from('menu_categories').select('id, title')
  if (categoriesError) throw new Error(categoriesError.message)
  let oldClient: any = null
  if (oldEvent.client_id && snap.client) {
    const { data, error } = await supabase.from('clients').select('*').eq('id', oldEvent.client_id).single()
    if (error) throw new Error(error.message)
    oldClient = data
  }

  // Versions saved before category_id was recorded only hold a title such as "Day 1 (5 Jan) - LUNCH"
  const findCategoryId = (title: string, savedId?: string | null): string | null => {
    if (savedId) return savedId
    const current = (oldRows || []).find((r: any) => r.category_title === title && r.category_id)
    if (current) return current.category_id
    const byTitle = (categories || [])
      .filter((c: any) => title === c.title || title.endsWith(` - ${c.title}`))
      .sort((a: any, b: any) => b.title.length - a.title.length)[0]
    return byTitle ? byTitle.id : null
  }

  const newEventValues = {
    event_date: snap.event.startDate,
    end_date: snap.event.endDate,
    event_type: snap.event.eventType,
    event_size: snap.event.eventSize,
    venue_name: snap.event.venueName,
    venue_address: snap.event.fullAddress,
    city: snap.event.city,
    state: snap.event.state,
    venue_zipcode: snap.event.venueZipcode,
    google_maps_link: snap.event.googleMapsLink,
    poc_name: snap.event.pocName,
    poc_mobile: snap.event.pocMobile,
    poc_email: snap.event.pocEmail,
    terms_and_conditions: snap.terms,
    annexure_c: snap.annexure_c,
  }
  const newClientValues = snap.client && {
    entity_name: snap.client.clientName,
    gst_number: snap.client.clientGst,
    contact_person: snap.client.clientContact,
    mobile: snap.client.clientMobile,
    email: snap.client.clientEmail,
    address: snap.client.clientAddress,
    city: snap.client.clientCity,
    state: snap.client.clientState,
  }
  const previousValues = (keys: object, row: any) => Object.fromEntries(Object.keys(keys).map(k => [k, row[k]]))

  // 2. Add the restored menu first and remove the old one last, so the event is never left without a menu
  let newRowIds: string[] = []
  let eventChanged = false
  let clientChanged = false
  try {
    if (snap.selections && snap.selections.length > 0) {
      const { data, error } = await supabase.from('menu_selections').insert(snap.selections.map((s, idx) => ({
        event_id: eventId,
        category_id: findCategoryId(s.category_title, s.category_id),
        category_title: s.category_title,
        pax: s.pax,
        price_per_plate: s.price_per_plate,
        selected_items: JSON.stringify(s.selected_items || []),
        order_index: s.order_index || idx + 1,
      }))).select('id')
      if (error) throw new Error(error.message)
      newRowIds = (data || []).map((r: any) => r.id)
      if (newRowIds.length !== snap.selections.length) throw new Error('The menu could not be saved.')
    }

    await mustSave(supabase.from('events').update(newEventValues).eq('id', eventId).select('id'))
    eventChanged = true

    if (oldClient) {
      await mustSave(supabase.from('clients').update(newClientValues).eq('id', oldClient.id).select('id'))
      clientChanged = true
    }

    if (oldRows && oldRows.length > 0) {
      await mustSave(supabase.from('menu_selections').delete().in('id', oldRows.map((r: any) => r.id)).select('id'))
    }
  } catch (e) {
    const undoErrors: string[] = []
    const undo = async (write: PromiseLike<{ error: { message: string } | null }>) => {
      const { error } = await write
      if (error) undoErrors.push(error.message)
    }
    if (newRowIds.length > 0) await undo(supabase.from('menu_selections').delete().in('id', newRowIds))
    if (eventChanged) await undo(supabase.from('events').update(previousValues(newEventValues, oldEvent)).eq('id', eventId))
    if (clientChanged) await undo(supabase.from('clients').update(previousValues(newClientValues, oldClient)).eq('id', oldClient.id))
    throw new Error(errorText(e).replace(/\.?$/, '.') + (undoErrors.length > 0
      ? ' Some details may be half changed. Please check this quotation before using it.'
      : ' Nothing was changed.'))
  }

  // 3. Save a new version representing this rollback
  const rollbackSummary = `Rollback: Restored to v${targetVersion.versionNumber} (originally from ${new Date(targetVersion.createdAt).toLocaleDateString('en-GB')})`
  let rollbackVersion: QuotationVersion
  try {
    rollbackVersion = await saveQuotationVersion({
    eventId,
    actorName,
    reason: `[Rollback to v${targetVersion.versionNumber}] ${reason.trim() || 'Restored previous version'}`,
    // Keep the category ids that were worked out above for the next restore
    snapshot: { ...snap, selections: snap.selections.map(s => ({ ...s, category_id: findCategoryId(s.category_title, s.category_id) })) },
    changesSummary: rollbackSummary,
    eventCode,
    clientName: snap.client.clientName,
    districtState,
    })
  } catch (e) {
    throw new Error(`Version ${targetVersion.versionNumber} was restored, but the restore is missing from the history. ${errorText(e)}`)
  }

  // 4. Activity log
  await recordActivity({
    actorName: actorName || 'Admin',
    clientName: snap.client.clientName || 'Client',
    action: `Reverted Quote to v${targetVersion.versionNumber}`,
    districtState: districtState || [snap.event.city, snap.event.state].filter(Boolean).join(', ') || 'Karnataka',
    eventStartDate: snap.event.startDate,
    eventCode: eventCode || 'EVENT',
    details: `Restored back to Version ${targetVersion.versionNumber}. Reason: ${reason.trim() || 'Previous version restored by user'}`,
  })

  return rollbackVersion
}
