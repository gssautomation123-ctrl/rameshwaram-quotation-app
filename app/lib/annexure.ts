// Annexure C of the quotation: meal timings, and what each extra hour costs.
// The usual charge is a setting (app_settings.extension_charge), never written in this code.

export type AnnexureCRow = { id: string; meal: string; timings: string; charges: string }

const USUAL_MEALS = [
    { id: 'ac1', meal: 'Breakfast', timings: '7:00 AM - 11:00 AM' },
    { id: 'ac2', meal: 'Lunch', timings: '12:00 PM - 3:00 PM' },
    { id: 'ac3', meal: 'High Tea', timings: '4:00 PM - 7:00 PM' },
    { id: 'ac4', meal: 'Dinner', timings: '7:00 PM - 11:00 PM' },
]

/** The usual charge from the settings, or '' when it is not set up. */
export function readExtensionCharge(settings: { extension_charge?: unknown } | null | undefined): string {
    const value = settings?.extension_charge
    return typeof value === 'string' ? value.trim() : ''
}

/** The rows for a quotation that has none of its own. */
export function usualAnnexureRows(charge: string): AnnexureCRow[] {
    return USUAL_MEALS.map(row => ({ ...row, charges: charge }))
}

/** The rows saved with the event, exactly as they are, or null when it has none. */
export function savedAnnexureRows(annexure: unknown): AnnexureCRow[] | null {
    const rows = (annexure as { rows?: unknown } | null | undefined)?.rows
    return Array.isArray(rows) ? rows : null
}
