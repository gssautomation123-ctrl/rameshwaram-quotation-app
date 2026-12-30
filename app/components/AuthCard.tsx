import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { field } from '@/app/components/ui'

/** The card used by every sign-in page. On phones it fills the screen below the logo. */
export default function AuthCard({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <div className="auth min-h-dvh bg-night flex flex-col items-center sm:justify-center sm:px-4 sm:py-10">
      <img src="/logo-tight.png" alt="The Rameshwaram Cafe" className="auth-logo w-32 my-9 sm:w-36 sm:mt-0 sm:mb-8" />
      <div className="auth-card w-full flex-1 rounded-t-[26px] bg-white px-6 pt-8 pb-[max(32px,env(safe-area-inset-bottom))] sm:max-w-[420px] sm:flex-none sm:rounded-2xl sm:p-8">
        <h1 className="text-[28px] sm:text-2xl leading-tight font-bold tracking-tight">{title}</h1>
        {text && <p className="mt-1 text-gray-500">{text}</p>}
        <div className="auth-body mt-6">{children}</div>
      </div>
    </div>
  )
}

/** A labelled box. Passwords get a button that shows what was typed. */
export function AuthField({ label, aside, type = 'text', ...rest }: { label: string; aside?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const secret = type === 'password'
  return (
    <div>
      <div className="flex justify-between items-baseline mb-1">
        <label htmlFor={id} className="text-sm font-medium text-gray-600">{label}</label>
        {aside}
      </div>
      <div className="relative">
        <input id={id} type={secret && shown ? 'text' : type} required className={`${field} w-full h-12 sm:h-11 ${secret ? 'pr-12' : ''}`} {...rest} />
        {secret && (
          <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 w-12 grid place-items-center text-gray-500 hover:text-ink">
            {shown ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        )}
      </div>
    </div>
  )
}

export const authButton = 'w-full h-12 sm:h-11 text-base'
export const authError = 'rounded-lg bg-red-50 px-3.5 py-3 font-medium text-red-700'
