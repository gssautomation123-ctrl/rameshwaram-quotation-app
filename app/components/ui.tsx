'use client'
import type { ReactNode } from 'react'
import { getComputedEventStatus } from '@/app/lib/eventStatus'

// ---------- Buttons ----------
const base = 'inline-flex items-center justify-center gap-2 rounded-[9px] font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const size = 'h-10 min-h-11 lg:min-h-0 px-4 text-[14.5px]'
export const btn = {
  primary: `${base} ${size} bg-leaf-700 text-white hover:bg-leaf-800`,
  secondary: `${base} ${size} bg-white border border-gray-300 text-ink hover:bg-gray-50`,
  soft: `${base} ${size} bg-leaf-100 text-leaf-900 hover:bg-leaf-200`,
  quiet: `${base} ${size} text-leaf-700 hover:bg-leaf-50`,
}
export const field = 'h-10 min-h-11 lg:min-h-0 rounded-[9px] border border-gray-300 bg-white px-3 text-[14.5px] text-ink placeholder:text-gray-500 outline-none focus:border-leaf-600 focus:ring-1 focus:ring-leaf-600'
export const tab = (on: boolean) => `h-9 min-h-11 lg:min-h-0 px-3.5 rounded-full text-[14.5px] font-medium whitespace-nowrap transition-colors ${on ? 'bg-ink text-white' : 'text-gray-500 hover:text-ink hover:bg-white/70'}`

// ---------- Where an event stands ----------
// The four petals are: menu received, quotation sent, confirmed, served
export type Progress = { done: number; waiting: boolean; label: string; clientText: string }

export function getProgress(event: any, hasMenu?: boolean): Progress {
  switch (getComputedEventStatus(event)) {
    case 'cancelled': return { done: 0, waiting: false, label: 'Cancelled', clientText: 'This event was cancelled.' }
    case 'event_closed': return event.status === 'confirmed'
      ? { done: 4, waiting: false, label: 'Served', clientText: 'This event is over. Thank you for choosing us.' }
      : { done: event.status === 'sent' ? 2 : 0, waiting: false, label: 'Date passed', clientText: 'The date of this event has passed.' }
    case 'event_today':
    case 'confirmed': return { done: 3, waiting: false, label: 'Confirmed', clientText: 'Your event is confirmed.' }
    case 'sent': return event.quote_submitted === false
      ? { done: 1, waiting: true, label: 'Quotation being changed', clientText: 'The cafe is updating your quotation.' }
      : { done: 2, waiting: false, label: 'Quotation sent', clientText: 'Your quotation is ready.' }
    case 'edit_requested': return { done: 0, waiting: true, label: 'Change requested', clientText: 'You asked to change the menu. The cafe will reply soon.' }
    case 'client_submitted': return { done: 1, waiting: true, label: 'Menu to review', clientText: 'We have your menu. The cafe is preparing your quotation.' }
    default: return hasMenu
      ? { done: 1, waiting: true, label: 'Quotation not sent', clientText: 'The cafe is preparing your quotation.' }
      : { done: 0, waiting: true, label: 'No menu yet', clientText: 'Choose your menu to get a quotation.' }
  }
}

const PETAL = 'M16 14.6C11.6 11.6 11.4 6.6 16 1.6c4.6 5 4.4 10 0 13Z'
export function Flower({ done, waiting = false, size = 30, className = '' }: { done: number; waiting?: boolean; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={`shrink-0 ${className}`} aria-hidden="true">
      {[0, 1, 2, 3].map(i => {
        const full = i < done, next = i === done && waiting
        return <path key={i} d={PETAL} transform={`rotate(${i * 90} 16 16)`} strokeWidth={1.5}
          fill={full ? 'var(--color-leaf-700)' : next ? 'var(--color-amber-400)' : 'none'}
          stroke={full ? 'var(--color-leaf-700)' : next ? 'var(--color-amber-500)' : '#a9bbb0'} />
      })}
    </svg>
  )
}

export function FlowerKey() {
  return (
    <div className="flex items-center gap-4 text-sm text-gray-500">
      {['Menu', 'Sent', 'Confirmed', 'Served'].map((t, k) => (
        <span key={t} className="flex items-center gap-1.5">
          <svg width={18} height={18} viewBox="0 0 32 32" aria-hidden="true">
            {[0, 1, 2, 3].map(i => <path key={i} d={PETAL} transform={`rotate(${i * 90} 16 16)`} strokeWidth={2}
              fill={i === k ? 'var(--color-leaf-700)' : 'none'} stroke={i === k ? 'var(--color-leaf-700)' : '#a9bbb0'} />)}
          </svg>{t}
        </span>
      ))}
    </div>
  )
}

export function Status({ event, hasMenu, size = 30 }: { event: any; hasMenu?: boolean; size?: number }) {
  const p = getProgress(event, hasMenu)
  return (
    <div className="flex items-center gap-2.5 text-[14.5px] font-medium leading-tight">
      <Flower done={p.done} waiting={p.waiting} size={size} />
      <span>{p.label}{event.menu_locked && <span className="block text-xs font-normal text-gray-500">Menu locked</span>}</span>
    </div>
  )
}

// ---------- Words and dates ----------
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** "BREAKFAST" in the database reads as "Breakfast" on screen. Mixed-case names are left alone. */
export function nice(text?: string | null): string {
  if (!text) return ''
  if (text !== text.toUpperCase()) return text
  return text.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s/&(-])([a-z])/g, (_, a, b) => a + b.toUpperCase())
}

/** 2, "2–3 Jan", or "30 Jan – 2 Feb" */
export function dateRange(start?: string | null, end?: string | null, month: 'short' | 'long' = 'short'): string {
  if (!start) return 'No date'
  const a = new Date(start), b = new Date(end || start)
  const m = (d: Date) => d.toLocaleDateString('en-GB', { month })
  if (day(a) === day(b)) return `${a.getDate()} ${m(a)}`
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate()}–${b.getDate()} ${m(b)}`
  return `${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`
}

export function daysAway(start?: string | null, end?: string | null): string {
  if (!start) return ''
  const now = day(new Date()), a = day(new Date(start)), b = day(new Date(end || start))
  if (now >= a && now <= b) return 'Today'
  const n = Math.round(((now < a ? a : b) - now) / 864e5)
  if (n === 1) return 'Tomorrow'
  if (n > 0) return `In ${n} days`
  return n === -1 ? 'Yesterday' : new Date(end || start).getFullYear() === new Date().getFullYear() ? `${-n} days ago` : String(new Date(start).getFullYear())
}

export const rupees = (n: number) => '₹' + Math.round(n || 0).toLocaleString('en-IN')

export function toast(message: string) {
  document.querySelectorAll('.toast').forEach(t => t.remove())
  const el = document.createElement('div')
  el.className = 'toast'
  el.setAttribute('role', 'status')
  el.textContent = message
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 2600)
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-14 text-center">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <div className="mt-1.5 text-gray-500">{children}</div>}
    </div>
  )
}
