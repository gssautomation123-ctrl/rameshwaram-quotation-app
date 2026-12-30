'use client'
import AuthCard, { AuthField, authButton, authError } from '@/app/components/AuthCard'
import { btn } from '@/app/components/ui'
import { useState } from 'react'
import { supabase } from '@/app/lib/supabase'
import { useRouter } from 'next/navigation'

export default function UpdatePasswordPage() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [success, setSuccess] = useState(false)

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setErrorMsg('')

    const { error } = await supabase.auth.updateUser({ password })

    if (error) {
      setErrorMsg(error.message)
    } else {
      setSuccess(true)
      setTimeout(() => {
        router.push('/portal/login')
      }, 3000)
    }
    setLoading(false)
  }

  if (success) return <AuthCard title="Password saved" text="Taking you to the login page."><span /></AuthCard>

  return (
    <AuthCard title="Choose a new password">
          <form onSubmit={handleUpdate} className="space-y-5">
            <AuthField label="New password" type="password" autoComplete="new-password"
              value={password} onChange={e => setPassword(e.target.value)} />

            {errorMsg && (
              <div role="alert" className={authError}>
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              disabled={loading}
              className={`${btn.primary} ${authButton}`}
            >
              {loading ? 'Saving…' : 'Save password'}
            </button>
          </form>
          
    </AuthCard>
  )
}
