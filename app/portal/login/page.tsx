'use client'
import AuthCard, { AuthField, authButton, authError } from '@/app/components/AuthCard'
import { btn } from '@/app/components/ui'
import { useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export default function PortalLoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setErrorMsg('')

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      setErrorMsg(error.message)
      setLoading(false)
    } else {
      router.push('/portal/dashboard')
    }
  }

  return (
    <AuthCard title="Your events" text="Log in to see your menus and quotations.">
          <form onSubmit={handleLogin} className="space-y-5">
            <AuthField label="Email" type="email" autoComplete="username" autoCapitalize="none" inputMode="email" placeholder="you@example.com"
              value={email} onChange={e => setEmail(e.target.value)} />

            <AuthField label="Password" type="password" autoComplete="current-password" aside={<Link href="/portal/reset-password" className="taplink text-sm font-semibold text-leaf-700 hover:underline">Forgot it?</Link>}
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
          <p className="mt-6 text-center text-gray-500">
            New here? <Link href="/portal/signup" className="taplink font-semibold text-leaf-700 hover:underline">Create an account</Link>
          </p>
    </AuthCard>
  )
}
