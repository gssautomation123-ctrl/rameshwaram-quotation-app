'use client'
import { useEffect, useState, FormEvent } from 'react'
import { supabase } from '@/app/lib/supabase'
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { btn, field, tab, toast } from '@/app/components/ui'
import AppSidebar from '@/app/components/AppSidebar'
import { useRouter } from 'next/navigation'

type Permissions = {
  dashboard: boolean
  calendar: boolean
  clients: boolean
  quotations: boolean
  menu: boolean
  settings: boolean
}

type UserProfile = {
  id: string
  email: string
  full_name: string
  permissions: Permissions
}

const defaultPermissions: Permissions = {
  dashboard: false,
  calendar: false,
  clients: false,
  quotations: false,
  menu: false,
  settings: false
}

export default function SettingsPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('general')

  // App Settings Fields
  const [reminderDays, setReminderDays] = useState(2)
  const [adminEmail, setAdminEmail] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [companyPhone, setCompanyPhone] = useState('')
  const [companyAddress, setCompanyAddress] = useState('')
  const [defaultTandC, setDefaultTandC] = useState('')
  const [defaultValidity, setDefaultValidity] = useState(14)

  // Financial Details Fields
  const [bankName, setBankName] = useState('')
  const [bankAccountName, setBankAccountName] = useState('')
  const [bankAccountNo, setBankAccountNo] = useState('')
  const [bankIfsc, setBankIfsc] = useState('')
  const [bankBranch, setBankBranch] = useState('')

  // Email & WhatsApp Pending Activities Reminders Fields
  const [whatsappPhone, setWhatsappPhone] = useState('')
  const [whatsappWebhookUrl, setWhatsappWebhookUrl] = useState('')
  const [enableEmailReminders, setEnableEmailReminders] = useState(true)
  const [enableWhatsappReminders, setEnableWhatsappReminders] = useState(true)

  // Interactive Reminder Runner State
  const [isRunningReminders, setIsRunningReminders] = useState(false)
  const [reminderResult, setReminderResult] = useState<any>(null)

  // State for Global Save bar
  const [saving, setSaving] = useState(false)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)

  // User Management Fields
  const [users, setUsers] = useState<UserProfile[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingUserId, setEditingUserId] = useState<string | null>(null)

  // Modal Form State
  const [modalEmail, setModalEmail] = useState('')
  const [modalPassword, setModalPassword] = useState('')
  const [modalName, setModalName] = useState('')
  const [modalPermissions, setModalPermissions] = useState<Permissions>(defaultPermissions)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [newLogin, setNewLogin] = useState<{ name: string; email: string; password: string } | null>(null)

  useEffect(() => {
    async function init() {
      // Get auth token for API calls
      const { data: { session } } = await supabase.auth.getSession()
      if (session) {
        // Role Check
        const { data: clientUser } = await supabase.from('clients').select('id').eq('auth_user_id', session.user.id).single()
        if (clientUser) {
          router.replace('/portal/dashboard')
          return
        }
      } else {
        router.push('/login')
        return
      }

      // Fetch settings
      const { data: s } = await supabase.from('app_settings').select('*').single()
      if (s) {
        setReminderDays(s.reminder_days ?? 2)
        setAdminEmail(s.admin_email || '')
        setCompanyName(s.company_name || '')
        setCompanyPhone(s.company_phone || '')
        setCompanyAddress(s.company_address || '')
        setDefaultTandC(s.default_t_and_c || '')
        setDefaultValidity(s.default_validity_days || 14)

        // Load Financial Details
        setBankName(s.bank_name || '')
        setBankAccountName(s.bank_account_name || '')
        setBankAccountNo(s.bank_account_no || '')
        setBankIfsc(s.bank_ifsc || '')
        setBankBranch(s.bank_branch || '')

        // Load WhatsApp & Reminders Settings
        setWhatsappPhone(s.whatsapp_phone || '')
        setWhatsappWebhookUrl(s.whatsapp_webhook_url || '')
        setEnableEmailReminders(s.enable_email_reminders !== false)
        setEnableWhatsappReminders(s.enable_whatsapp_reminders !== false)
      }

      // Fetch users
      fetchUsers()
      setLoading(false)
    }
    init()
  }, [])

  // UNSAVED CHANGES GUARD
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedChanges])

  async function fetchUsers() {
    // Get token natively every time since the state might not be instantly available on first load
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return

    try {
      const res = await fetch('/api/users/list', {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      })
      const data = await res.json()
      if (data.users) {
        setUsers(data.users)
      } else {
        console.error("Failed to fetch users:", data.error)
      }
    } catch (err) {
      console.error("Network error fetching users:", err)
    }
  }

  async function saveSettings() {
    setSaving(true)
    const { error } = await supabase.from('app_settings').upsert({
      id: 1,
      reminder_days: reminderDays,
      admin_email: adminEmail,
      company_name: companyName,
      company_phone: companyPhone,
      company_address: companyAddress,
      default_t_and_c: defaultTandC,
      default_validity_days: defaultValidity,
      bank_name: bankName,
      bank_account_name: bankAccountName,
      bank_account_no: bankAccountNo,
      bank_ifsc: bankIfsc,
      bank_branch: bankBranch,
      whatsapp_phone: whatsappPhone,
      whatsapp_webhook_url: whatsappWebhookUrl,
      enable_email_reminders: enableEmailReminders,
      enable_whatsapp_reminders: enableWhatsappReminders
    });
    setSaving(false)
    if (error) {
      alert("Settings were not saved: " + error.message)
      return
    }
    setHasUnsavedChanges(false)
    toast('Settings saved')
  }

  async function runPendingActivitiesReminders() {
    setIsRunningReminders(true)
    setReminderResult(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch('/api/cron/reminders', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${session?.access_token || ''}` }
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Request failed')
      setReminderResult(data)
    } catch (err: any) {
      alert("The reminders did not run: " + err.message)
    } finally {
      setIsRunningReminders(false)
    }
  }

  function openNewUserModal() {
    setEditingUserId(null)
    setModalEmail('')
    setModalPassword('')
    setModalName('')
    setModalPermissions({ ...defaultPermissions })
    setIsModalOpen(true)
  }

  function openEditUserModal(user: UserProfile) {
    setEditingUserId(user.id)
    setModalEmail(user.email)
    setModalPassword('')
    setModalName(user.full_name)
    setModalPermissions(user.permissions || { ...defaultPermissions })
    setIsModalOpen(true)
  }

  async function handleUserSubmit(e: FormEvent) {
    e.preventDefault()
    // Read it fresh each time: a token kept from page load stops working after an hour
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return router.push('/login')
    setIsSubmitting(true)

    const payload = {
      email: modalEmail,
      password: modalPassword,
      fullName: modalName,
      permissions: modalPermissions,
      ...(editingUserId && { userId: editingUserId }) // Attach ID if editing
    }

    const endpoint = editingUserId ? '/api/users/update' : '/api/users/create'

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(payload)
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to process request')

      // The password is never stored in readable form, so this is the only chance to copy it
      if (modalPassword) setNewLogin({ name: modalName, email: modalEmail, password: modalPassword })
      setModalPassword('')
      await fetchUsers()
      setIsModalOpen(false)
    } catch (err: any) {
      alert("Error: " + err.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function deleteUser(id: string) {
    if (!confirm("Remove this person? They will not be able to log in any more.")) return
    // Read it fresh each time: a token kept from page load stops working after an hour
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return router.push('/login')

    try {
      const res = await fetch('/api/users/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ userId: id })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to delete')

      await fetchUsers()
    } catch (err: any) {
      alert("The person was not removed: " + err.message)
    }
  }

  async function copyNewLogin() {
    if (!newLogin) return
    const text = `Hi ${newLogin.name},\n\nHere are your login details for The Rameshwaram Cafe quotation system.\n\nDashboard: ${window.location.origin}/login\nEmail: ${newLogin.email}\nPassword: ${newLogin.password}\n\nPlease keep these details private.`
    try {
      await navigator.clipboard.writeText(text)
      toast('Copied. Paste it into a message to this person.')
    } catch {
      alert('Could not copy. Please write the details down instead.')
    }
  }

  if (loading) return null

  const label = 'block text-sm font-medium text-gray-600'
  const input = `${field} w-full mt-1 font-normal`
  const card = 'rounded-[14px] bg-white p-5 sm:p-6'
  const permissionNames: Record<string, string> = { dashboard: 'Events', calendar: 'Calendar', menu: 'Menu', clients: 'Clients', settings: 'Settings', quotations: 'Quotations' }
  const access = (u: UserProfile) => {
    const on = Object.entries(u.permissions || {}).filter(([, v]) => v).map(([k]) => permissionNames[k] || k)
    return on.length === Object.keys(u.permissions || {}).length ? 'Everything' : on.join(', ') || 'Nothing yet'
  }
  const report = reminderResult?.summaryReport
  const rules = [
    ['Coming up', 'Events in the next 7 days', 'Every day', report?.upcomingEventsCount],
    ['New requests', 'Menus and changes waiting for the cafe', 'Every day', report?.newRequestsCount],
    ['Cancelled', 'Cancelled events whose date has not passed', 'Every day', report?.rejectedEventsCount],
    ['Menu not locked', 'The event is close and the client can still change the menu', `${reminderDays} days before`, report?.menuLockingWarningCount],
    ['Quotation not sent', 'The event is close and the quotation is not sent', `${reminderDays} days before`, report?.quotationLockingWarningCount],
  ] as const

  return (
    <div className="flex h-dvh">
      <AppSidebar />
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-4xl px-4 lg:px-8 pt-[74px] lg:pt-7 pb-36">
          <h1 className="text-2xl lg:text-[30px] font-bold tracking-tight">Settings</h1>
          <div className="flex gap-1 mt-4 mb-4 overflow-x-auto">
            {[['general', 'Cafe and bank'], ['reminders', 'Reminders'], ['users', 'People']].map(([id, name]) => (
              <button key={id} onClick={() => setActiveTab(id)} className={tab(activeTab === id)}>{name}</button>
            ))}
          </div>

          {activeTab === 'general' && (
            <div className="space-y-4">
              <section className={card}>
                <h2 className="text-lg font-semibold mb-4">Cafe</h2>
                <div className="grid md:grid-cols-2 gap-4">
                <label className={label}>Name
                  <input className={input} value={companyName} onChange={e => { setCompanyName(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                <label className={label}>Phone
                  <input inputMode="tel" className={input} value={companyPhone} onChange={e => { setCompanyPhone(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                <label className={`${label} md:col-span-2`}>Address
                  <textarea rows={2} className={`${input} h-auto py-2`} value={companyAddress} onChange={e => { setCompanyAddress(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                </div>
              </section>
              <section className={card}>
                <h2 className="text-lg font-semibold">Bank account</h2>
                <p className="text-gray-500 mb-4">Clients see this on every quotation, PDF and Word file.</p>
                <div className="grid md:grid-cols-2 gap-4">
                <label className={`${label} md:col-span-2`}>Account name
                  <input className={input} value={bankAccountName} onChange={e => { setBankAccountName(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                <label className={label}>Bank
                  <input className={input} value={bankName} onChange={e => { setBankName(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                <label className={label}>Account number
                  <input inputMode="numeric" className={input} value={bankAccountNo} onChange={e => { setBankAccountNo(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                <label className={label}>IFSC code
                  <input className={input} value={bankIfsc} onChange={e => { setBankIfsc(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                <label className={label}>Branch
                  <input className={input} value={bankBranch} onChange={e => { setBankBranch(e.target.value); setHasUnsavedChanges(true) }} />
                </label>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'reminders' && (
            <div className="space-y-4">
              <section className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                  <div><h2 className="text-lg font-semibold">What we remind you about</h2><p className="text-gray-500">One message every morning after 9:30, by email or WhatsApp. No message when there is nothing to report.</p></div>
                  <button onClick={runPendingActivitiesReminders} disabled={isRunningReminders} className={btn.secondary}>{isRunningReminders ? 'Checking…' : 'Check and send now'}</button>
                </div>
                {rules.map(([name, text, when, count]) => (
                  <div key={name} className="flex items-center justify-between gap-4 py-3 border-b border-gray-200 last:border-0">
                    <div><p className="font-semibold">{name}</p><p className="text-gray-500">{text}</p></div>
                    <p className="text-right whitespace-nowrap">{reminderResult ? <b className="text-xl font-bold">{count ?? 0}</b> : <span className="text-gray-500">{when}</span>}</p>
                  </div>
                ))}
                {reminderResult && (
                  <div className="mt-4 rounded-xl bg-ground p-4 space-y-3">
                    <p><b className="font-semibold">Email:</b> {reminderResult.emailSent ? 'sent' : reminderResult.emailError || 'not set up yet'}</p>
                    <p><b className="font-semibold">WhatsApp:</b> {reminderResult.whatsappSent ? 'sent' : reminderResult.whatsappError || 'not set up yet. You can send it yourself below.'}</p>
                    {reminderResult.whatsappMessage && (
                      <>
                        <pre className="rounded-lg bg-white p-4 font-sans whitespace-pre-wrap max-h-60 overflow-y-auto">{reminderResult.whatsappMessage}</pre>
                        <div className="flex flex-wrap gap-2.5">
                          {reminderResult.whatsappUrl && <a href={reminderResult.whatsappUrl} target="_blank" rel="noopener noreferrer" className={btn.primary}>Open in WhatsApp</a>}
                          <button onClick={() => { navigator.clipboard.writeText(reminderResult.whatsappMessage).then(() => toast('Message copied')) }} className={btn.secondary}><Copy size={16} /> Copy the message</button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>
              <section className={card}>
                <h2 className="text-lg font-semibold mb-4">Who gets them</h2>
                <div className="grid md:grid-cols-2 gap-4">
                <label className={label}>WhatsApp number
                  <input inputMode="tel" className={input} value={whatsappPhone} onChange={e => { setWhatsappPhone(e.target.value); setHasUnsavedChanges(true) }} placeholder="With the country code, like +91" />
                </label>
                <label className={label}>Email
                  <input className={input} value={adminEmail} onChange={e => { setAdminEmail(e.target.value); setHasUnsavedChanges(true) }} type="email" />
                </label>
                <label className={label}>Warn this many days before an event
                  <input inputMode="numeric" type="number" min="0" className={input} value={reminderDays} onChange={e => { setReminderDays(Math.max(0, parseInt(e.target.value) || 0)); setHasUnsavedChanges(true) }} />
                </label>
                <label className={label}>WhatsApp webhook (only if you have one)
                  <input inputMode="url" className={input} value={whatsappWebhookUrl} onChange={e => { setWhatsappWebhookUrl(e.target.value); setHasUnsavedChanges(true) }} type="url" placeholder="https://" />
                </label>
                </div>
                <div className="flex flex-wrap gap-x-8 gap-y-3 mt-5">
                  <label className="flex items-center gap-2.5 max-lg:min-h-11 font-medium"><input type="checkbox" className="h-4 w-4 max-lg:h-5 max-lg:w-5 accent-leaf-700" checked={enableEmailReminders} onChange={e => { setEnableEmailReminders(e.target.checked); setHasUnsavedChanges(true) }} /> Send by email</label>
                  <label className="flex items-center gap-2.5 max-lg:min-h-11 font-medium"><input type="checkbox" className="h-4 w-4 max-lg:h-5 max-lg:w-5 accent-leaf-700" checked={enableWhatsappReminders} onChange={e => { setEnableWhatsappReminders(e.target.checked); setHasUnsavedChanges(true) }} /> Send by WhatsApp</label>
                </div>
              </section>
            </div>
          )}

          {activeTab === 'users' && (
            <section className="rounded-[14px] bg-white">
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-200">
                <div><h2 className="text-lg font-semibold">People who can log in</h2><p className="text-gray-500">Anyone with Settings can add and remove people.</p></div>
                <button onClick={openNewUserModal} className={btn.primary}><Plus size={18} /> Add a person</button>
              </div>
              {users.length === 0 && <p className="px-5 py-10 text-gray-500">Loading people…</p>}
              {users.map(u => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 px-5 py-4 border-b border-gray-200 last:border-0">
                  <div className="min-w-0 flex-1"><p className="text-[16.5px] font-semibold">{u.full_name}</p><p className="text-gray-500 break-all">{u.email}</p></div>
                  <p className="w-full sm:w-52 order-last sm:order-none">{access(u)}</p>
                  <div className="flex gap-1.5">
                    <button onClick={() => openEditUserModal(u)} className={btn.secondary}><Pencil size={16} /> Edit</button>
                    <button onClick={() => deleteUser(u.id)} title="Remove this person" aria-label={`Remove ${u.full_name}`} className="h-10 w-10 flex items-center justify-center rounded-lg text-gray-500 hover:text-red-700 hover:bg-gray-100"><Trash2 size={18} /></button>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      </main>

      {hasUnsavedChanges && (
        <div className="fixed bottom-[70px] lg:bottom-0 left-0 right-0 lg:left-[212px] z-50 bg-white border-t border-gray-200 px-4 lg:px-8 py-3.5">
          <div className="max-w-4xl lg:pr-16 flex items-center justify-between gap-4">
            <p className="font-medium">You have changes that are not saved.</p>
            <button onClick={saveSettings} disabled={saving} className={btn.primary}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
      )}

      {/* NEW LOGIN DETAILS: shown once, straight after a password is set */}
      {newLogin && (
        <div className="sheet fixed inset-0 bg-night/50 z-[60] flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="new-login-title" className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h2 id="new-login-title" className="text-lg font-semibold mb-1.5">Password set for {newLogin.name}</h2>
            <p className="text-gray-500 mb-4">Copy it now. For safety, it can&apos;t be shown again. If it gets lost, edit this person and set a new one.</p>
            <dl className="rounded-xl bg-ground p-4 space-y-1 break-all mb-5">
              <div>{newLogin.email}</div>
              <div>{newLogin.password}</div>
            </dl>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setNewLogin(null)} className={btn.secondary}>Done</button>
              <button type="button" onClick={copyNewLogin} className={btn.primary}><Copy size={16} /> Copy login details</button>
            </div>
          </div>
        </div>
      )}

      {/* ADD OR EDIT A PERSON */}
      {isModalOpen && (
        <div className="sheet fixed inset-0 bg-night/50 z-[60] flex items-center justify-center p-2 sm:p-4">
          <form onSubmit={handleUserSubmit} className="bg-white rounded-2xl max-w-lg w-full shadow-2xl max-h-[94dvh] flex flex-col">
            <h2 className="text-lg font-semibold px-5 py-4 border-b border-gray-200">{editingUserId ? 'Edit person' : 'Add a person'}</h2>
            <div className="p-5 space-y-4 overflow-y-auto">
              <label className={label}>Name<input required className={input} value={modalName} onChange={e => setModalName(e.target.value)} /></label>
              <label className={label}>Email<input required type="email" className={input} value={modalEmail} onChange={e => setModalEmail(e.target.value)} /></label>
              <label className={label}>{editingUserId ? 'New password (leave empty to keep the old one)' : 'Password'}<input required={!editingUserId} type="text" autoComplete="off" className={input} value={modalPassword} onChange={e => setModalPassword(e.target.value)} placeholder="At least 6 characters" /></label>
              <fieldset>
                <legend className={`${label} mb-1`}>What they can open</legend>
                {Object.keys(defaultPermissions).map(key => (
                  <label key={key} className="flex items-center gap-3 min-h-10 border-b border-gray-200 last:border-0 font-medium text-ink">
                    <input type="checkbox" className="h-4 w-4 max-lg:h-5 max-lg:w-5 accent-leaf-700" checked={modalPermissions[key as keyof Permissions]} onChange={e => setModalPermissions({ ...modalPermissions, [key]: e.target.checked })} />
                    {permissionNames[key] || key}{key === 'settings' && <span className="font-normal text-gray-500">can also add and remove people</span>}
                  </label>
                ))}
              </fieldset>
            </div>
            <div className="flex justify-end gap-2.5 px-5 py-4 border-t border-gray-200">
              <button type="button" onClick={() => setIsModalOpen(false)} className={btn.secondary}>Cancel</button>
              <button type="submit" disabled={isSubmitting} className={btn.primary}>{isSubmitting ? 'Saving…' : editingUserId ? 'Save changes' : 'Add person'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
