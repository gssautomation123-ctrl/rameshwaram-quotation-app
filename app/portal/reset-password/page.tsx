'use client'
import AuthCard, { AuthField, authButton, authError } from '@/app/components/AuthCard'
import { btn } from '@/app/components/ui'
import { useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import Link from 'next/link'

export default function ResetPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setMessage('')
    setErrorMsg('')

    // Come back to the address this page is open on, so every web address of the app works
    const siteUrl = window.location.origin

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${siteUrl}/portal/update-password`,
    })

    if (error) {
      setErrorMsg(error.message)
    } else {
      setMessage('Password reset instructions have been sent to your email.')
    }
    setLoading(false)
  }

  return (
    <AuthCard title="Forgot your password?" text="We will email you a link to set a new one.">
          <form onSubmit={handleReset} className="space-y-5">
            <AuthField label="Email" type="email" autoComplete="username" autoCapitalize="none" inputMode="email" placeholder="you@example.com"
              value={email} onChange={e => setEmail(e.target.value)} />

            {errorMsg && (
              <div role="alert" className={authError}>
                <span>{errorMsg}</span>
              </div>
            )}

            {message && (
              <div className="rounded-lg bg-leaf-50 px-3.5 py-3 font-medium text-leaf-800">
                <span>{message}</span>
              </div>
            )}

            <button
              disabled={loading}
              className={`${btn.primary} ${authButton}`}
            >
              {loading ? 'Sending…' : 'Send the link'}
            </button>
          </form>
          <p className="mt-6 text-center text-gray-500">
            Remembered your password? <Link href="/portal/login" className="taplink font-semibold text-leaf-700 hover:underline">Log in</Link>
          </p>
    </AuthCard>
  )
}
