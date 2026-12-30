'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { supabase } from '@/app/lib/supabase'
import { useState, useEffect } from 'react'
import { House, Calendar, Users, Utensils, History, Settings, CircleQuestionMark, LogOut, Menu, X } from 'lucide-react'
import { getProgress } from './ui'

export default function AppSidebar() {
  const pathname = usePathname()
  const router = useRouter()
  const [isOpen, setIsOpen] = useState(false)

  const [profile, setProfile] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [waiting, setWaiting] = useState(0)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('admin_login_name')
    }

    async function fetchUserAccess() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        router.push('/login')
        return
      }

      const { data: userProfile, error: profileError } = await supabase.from('profiles').select('*').eq('id', user.id).single()
      if (userProfile) {
        setProfile(userProfile)
        if (typeof window !== 'undefined') {
          if (userProfile.full_name) localStorage.setItem('auth_user_name', userProfile.full_name)
          if (userProfile.email) localStorage.setItem('auth_user_email', userProfile.email)
        }

        // Strict Protection: If they are on a protected URL without the checkbox permission, kick them out
        const perms = userProfile.permissions || {}
        // (The database refuses the data too, see supabase/release_3_staff_permissions.sql)
        const pages = { '/calendar': 'calendar', '/clients': 'clients', '/quotation': 'quotations', '/menu-manager': 'menu', '/settings': 'settings' }
        const needed = pathname === '/' ? 'dashboard' : Object.entries(pages).find(([path]) => pathname.startsWith(path))?.[1]
        if (needed && !perms[needed]) {
          router.replace(perms.dashboard ? '/' : perms.calendar ? '/calendar' : perms.clients ? '/clients' : perms.menu ? '/menu-manager' : perms.settings ? '/settings' : '/getting-started')
        }
      } else {
        console.error("Failed to load user profile. Make sure rbac_profiles.sql and grant_admin.sql were executed:", profileError)
      }
      setLoading(false)

      // The yellow number: events that need the cafe to do something
      const { data: open } = await supabase.from('events').select('event_date, end_date, status, quote_status, quote_submitted')
      setWaiting((open || []).filter(e => getProgress(e).waiting).length)
    }
    fetchUserAccess()
  }, [pathname])

  // Logout Handler
  const handleLogout = async () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('admin_login_name')
      localStorage.removeItem('auth_user_name')
      localStorage.removeItem('auth_user_email')
    }
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  const isActive = (path: string) => pathname === path || (path !== '/' && pathname.startsWith(path)) || (path === '/' && pathname.startsWith('/quotation'))

  if (loading) return null // Wait for permissions

  const perms = profile?.permissions || {}
  const seesEvents = perms.dashboard || perms.calendar || perms.clients || perms.quotations
  const userEmail = profile?.email || ''
  const displayName = profile?.full_name?.trim() || (userEmail ? userEmail.split('@')[0] : 'Admin')

  const links = [
    { href: '/', label: 'Events', Icon: House, show: perms.dashboard, count: waiting },
    { href: '/calendar', label: 'Calendar', Icon: Calendar, show: perms.calendar },
    { href: '/clients', label: 'Clients', Icon: Users, show: perms.clients },
    null,
    { href: '/menu-manager', label: 'Menu', Icon: Utensils, show: perms.menu },
    { href: '/logs', label: 'Activity', Icon: History, show: seesEvents },
    null,
    { href: '/settings', label: 'Settings', Icon: Settings, show: perms.settings },
    { href: '/getting-started', label: 'Getting started', Icon: CircleQuestionMark, show: true },
  ]

  const navContent = (
    <>
      <img src="/logo-tight.png" alt="The Rameshwaram Cafe" className="w-32 mx-auto mt-6 mb-7" />
      <nav className="flex-1 px-3 overflow-y-auto">
        {links.map((l, i) => !l ? <div key={i} className="h-5" /> : l.show && (
          <Link key={l.href} href={l.href} onClick={() => setIsOpen(false)} aria-current={isActive(l.href) ? 'page' : undefined}
            className={`flex items-center gap-3 px-3 h-12 lg:h-10.5 mb-0.5 rounded-[9px] text-[15px] transition-colors ${isActive(l.href) ? 'bg-gray-50 text-night font-semibold' : 'text-[#cfe0d6] font-medium hover:bg-white/10 hover:text-white'}`}>
            <l.Icon size={18} strokeWidth={1.8} /> {l.label}
            {!!l.count && <span className="ml-auto rounded-full bg-amber-400 px-2 text-xs font-bold text-amber-950" title="Events waiting for you">{l.count}</span>}
          </Link>
        ))}
      </nav>
      <div className="m-3 pt-3.5 px-3 max-lg:pb-[env(safe-area-inset-bottom)] border-t border-white/15 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-white truncate" title={userEmail}>{displayName}</p>
          <p className="text-xs text-[#a9c4b7]">{perms.settings ? 'Admin' : 'Staff'}</p>
        </div>
        <button onClick={handleLogout} className="tap p-2 -mr-2 rounded-lg text-[#cfe0d6] hover:bg-white/10 hover:text-white" title="Log out" aria-label="Log out"><LogOut size={18} /></button>
      </div>
    </>
  )

  const tabs = [
    { href: '/', label: 'Events', Icon: House, show: perms.dashboard },
    { href: '/calendar', label: 'Calendar', Icon: Calendar, show: perms.calendar },
    { href: '/clients', label: 'Clients', Icon: Users, show: perms.clients },
    { href: '/menu-manager', label: 'Menu', Icon: Utensils, show: perms.menu },
  ]

  return (
    <>
      {/* Phone and tablet: name on top, main pages at the bottom */}
      <header className="lg:hidden fixed top-0 inset-x-0 h-14 bg-night text-white z-40 flex items-center gap-3 px-4 print:hidden">
        <img src="/logo-mark.png" alt="" className="h-10" />
        <span className="font-semibold text-[17px]">The Rameshwaram Cafe</span>
      </header>
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-gray-200 flex px-1.5 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] print:hidden">
        {tabs.filter(t => t.show).map(t => (
          <Link key={t.href} href={t.href} className={`flex-1 flex flex-col items-center gap-0.5 min-h-11 text-[13px] ${isActive(t.href) ? 'text-leaf-700 font-semibold' : 'text-gray-500'}`}>
            <t.Icon size={22} strokeWidth={1.8} /> {t.label}
          </Link>
        ))}
        <button type="button" onClick={() => setIsOpen(true)} className="flex-1 flex flex-col items-center gap-0.5 text-[13px] text-gray-500"><Menu size={22} strokeWidth={1.8} /> More</button>
      </nav>

      <aside className="hidden lg:flex w-[212px] bg-night flex-col h-dvh shrink-0 sticky top-0 print:hidden">{navContent}</aside>

      {isOpen && (
        <div className="fixed inset-0 z-[100] lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-night flex flex-col">
            <button onClick={() => setIsOpen(false)} className="tap absolute right-2 top-2 p-2 text-white z-10" aria-label="Close menu"><X size={22} /></button>
            {navContent}
          </aside>
        </div>
      )}
    </>
  )
}
