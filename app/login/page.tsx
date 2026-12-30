'use client'
import AuthCard, { AuthField, authButton, authError } from '@/app/components/AuthCard'
import { btn } from '@/app/components/ui'
import { useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      setErrorMsg(error.message)
      setLoading(false)
    } else {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('admin_login_name')
        if (data?.user) {
          const { data: profile } = await supabase.from('profiles').select('full_name').eq('id', data.user.id).single()
          const fullName = profile?.full_name?.trim() || data.user.user_metadata?.full_name || email.split('@')[0] || 'Admin'
          localStorage.setItem('auth_user_name', fullName)
          localStorage.setItem('auth_user_email', data.user.email || email)
        }
      }
      // Success! Go to Dashboard
      router.push('/')
    }
  }

  return (
    <AuthCard title="Log in" text="For the cafe team">
          <form onSubmit={handleLogin} className="space-y-5">
            <AuthField label="Email" type="email" autoComplete="username" autoCapitalize="none" inputMode="email" placeholder="you@example.com"
              value={email} onChange={e => setEmail(e.target.value)} />

            <AuthField label="Password" type="password" autoComplete="current-password"
              value={password} onChange={e => { setPassword(e.target.value); setErrorMsg('') }} />

            {errorMsg && (
              <div role="alert" className={authError}>
                <span>{errorMsg === 'Invalid login credentials' ? 'Incorrect email or password. Please try again.' : errorMsg}</span>
              </div>
            )}

            <button
              disabled={loading}
              className={`${btn.primary} ${authButton}`}
            >
              {loading ? 'Logging in…' : 'Log in'}
            </button>
          </form>
          
    </AuthCard>
  )
}
