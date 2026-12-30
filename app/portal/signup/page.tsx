'use client'
import AuthCard, { AuthField, authButton, authError } from '@/app/components/AuthCard'
import { btn } from '@/app/components/ui'
import { useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export default function SignupPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [entityName, setEntityName] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [mobile, setMobile] = useState('')
  
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setErrorMsg('')

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
    })

    if (authError) {
      setErrorMsg(authError.message)
      setLoading(false)
      return
    }

    if (authData.user) {
      // Create the client record mapped to this user
      const { error: clientError } = await supabase.from('clients').insert([{
        auth_user_id: authData.user.id,
        email: email,
        entity_name: entityName,
        contact_person: contactPerson,
        mobile: mobile
      }])

      if (clientError) {
        setErrorMsg("Error creating client profile: " + clientError.message)
        setLoading(false)
        return
      }

      // Automatically sign in the user if email confirmation is disabled
      router.push('/portal/dashboard')
    }
  }

  return (
    <AuthCard title="Create your account" text="Then tell us about your event and choose the menu.">
          <form onSubmit={handleSignup} className="space-y-4">
            
            <div className="grid sm:grid-cols-2 gap-4 max-sm:gap-5">
              <AuthField label="Company or family name" type="text" autoComplete="organization"
                value={entityName} onChange={e => setEntityName(e.target.value)} />
              <AuthField label="Your name" type="text" autoComplete="name"
                value={contactPerson} onChange={e => setContactPerson(e.target.value)} />
            </div>

            <AuthField label="Mobile" type="tel" autoComplete="tel" inputMode="tel" placeholder="+91 98765 43210"
              value={mobile} onChange={e => setMobile(e.target.value)} />


            <AuthField label="Email" type="email" autoComplete="email" autoCapitalize="none" inputMode="email" placeholder="you@example.com"
              value={email} onChange={e => setEmail(e.target.value)} />

            <AuthField label="Choose a password" type="password" autoComplete="new-password"
              value={password} onChange={e => { setPassword(e.target.value); setErrorMsg('') }} />

            {errorMsg && (
              <div role="alert" className={authError}>
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              disabled={loading}
              className={`${btn.primary} ${authButton}`}
            >
              {loading ? 'Creating…' : 'Create account'}
            </button>
          </form>
          <p className="mt-6 text-center text-gray-500">
            Already have an account? <Link href="/portal/login" className="taplink font-semibold text-leaf-700 hover:underline">Log in</Link>
          </p>
    </AuthCard>
  )
}
