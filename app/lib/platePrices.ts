// Starting prices per plate. Server only: the prices are kept in the database
// (app_settings.plate_prices), never in this code, and clients must not get them.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isBananaLeaf } from './menuRules'

/** The first row that fits wins. Banana leaf meals only use the banana_leaf rows. */
export type PlatePriceRow = { meal: 'banana_leaf' | 'any'; min_guests: number; min_days: number; price: number }

export const PRICES_NOT_SET_UP = 'Prices are not set up yet. Please contact the cafe.'

const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0

/** The rows when every one of them is usable, or null. One bad row could give a wrong price. */
export function readPlatePrices(value: unknown): PlatePriceRow[] | null {
    if (!Array.isArray(value) || value.length === 0) return null
    const valid = value.every(row => row && (row.meal === 'banana_leaf' || row.meal === 'any')
        && isCount(row.min_guests) && isCount(row.min_days) && Number.isFinite(row.price) && row.price > 0)
    return valid ? value : null
}

/** The starting price for a meal, or null when no row fits. */
export function findPlatePrice(rows: PlatePriceRow[], mealTitle: string, guests: number, days: number): number | null {
    const meal = isBananaLeaf(mealTitle) ? 'banana_leaf' : 'any'
    return rows.find(row => row.meal === meal && guests >= row.min_guests && days >= row.min_days)?.price ?? null
}

/** Null when the prices are missing or not usable. The reason is in the server log. */
export async function loadPlatePrices(db: SupabaseClient): Promise<PlatePriceRow[] | null> {
    const { data, error } = await db.from('app_settings').select('plate_prices').eq('id', 1).maybeSingle()
    if (error && error.code !== '42703') throw error // 42703: the column has not been added yet
    const rows = readPlatePrices(data?.plate_prices)
    if (!rows) console.error('app_settings.plate_prices is missing or not valid', error?.message || '')
    return rows
}
