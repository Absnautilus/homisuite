import { useState, type FormEvent } from 'react'
import { Car, Compass, Utensils } from 'lucide-react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { selfRegisterServicePartner } from '../api'
import type { SelfRegisterableKind } from '../types'
import { PasswordField } from '../components/PasswordField'

const PENDING_KEY = 'homisuite.partner.pendingSignup'

// Stashed right before signUp() so a confirmation-email flow (signUp()
// returns no session yet) can still finish the job: Dashboard.tsx's own
// NoPartnerAccountError branch reads this the first time a session shows
// up with no service_partner_users row, calls
// selfRegisterServicePartner with it, then clears it. localStorage, not
// sessionStorage: clicking the confirmation link from a mail app normally
// opens a *new* tab/window, which doesn't share sessionStorage with the
// one this form was filled in on, but does share localStorage as long as
// it's the same browser. Not real credentials either way -- just the
// choices this form already collected.
export function stashPendingSignup(name: string, kind: SelfRegisterableKind, fullName: string) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ name, kind, fullName }))
  } catch {
    // Private browsing or a blocked store -- the email-confirmation path
    // just won't auto-finish; the person can always sign up again.
  }
}

export function readPendingSignup(): { name: string; kind: SelfRegisterableKind; fullName: string } | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function clearPendingSignup() {
  try {
    localStorage.removeItem(PENDING_KEY)
  } catch {
    // Nothing to clean up if this throws too.
  }
}

const KIND_OPTIONS: { value: SelfRegisterableKind; label: string; description: string; icon: typeof Car }[] = [
  { value: 'taxi_company', label: 'Transfer', description: 'Trasporti e navette per gli ospiti', icon: Car },
  { value: 'restaurant', label: 'Ristorazione', description: 'Ristorante o servizio di cucina', icon: Utensils },
  { value: 'experience_operator', label: 'Esperienze', description: 'Attività, tour, escursioni', icon: Compass },
]

export function SignupScreen() {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<SelfRegisterableKind | null>(null)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!kind) {
      setError('Scegli di cosa si occupa principalmente la tua attività.')
      return
    }
    setPending(true)
    setError(null)
    try {
      stashPendingSignup(name.trim(), kind, fullName.trim())
      const { data, error: signUpError } = await supabase.auth.signUp({ email: email.trim(), password })
      if (signUpError) throw signUpError
      if (!data.session) {
        // Email confirmation is on for this project -- nothing more to do
        // here; Dashboard finishes the job after the person confirms and
        // logs in for the first time.
        setAwaitingConfirmation(true)
        return
      }
      await selfRegisterServicePartner(name.trim(), kind, fullName.trim())
      clearPendingSignup()
      // AuthGate's own onAuthStateChange picks up the session that
      // signUp() already set and renders Dashboard -- nothing to navigate.
    } catch (cause) {
      clearPendingSignup()
      setError(cause instanceof Error && cause.message.includes('already registered')
        ? 'Esiste già un account con questa email.'
        : 'Registrazione non riuscita. Riprova tra poco.')
    } finally {
      setPending(false)
    }
  }

  if (awaitingConfirmation) {
    return (
      <main className="login-screen">
        <section className="login-card" aria-labelledby="signup-title">
          <div className="login-brand"><img className="mark" src="/icon-192.png" alt="" width={28} height={28} /><span>Homisuite Partner</span></div>
          <div className="login-copy">
            <p className="eyebrow">Quasi fatto</p>
            <h1 id="signup-title">Controlla la tua email</h1>
            <p>Abbiamo inviato un link di conferma a {email}. Apri l'email e poi accedi per completare la registrazione della tua attività.</p>
          </div>
        </section>
      </main>
    )
  }

  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="signup-title">
        <div className="login-brand"><img className="mark" src="/icon-192.png" alt="" width={28} height={28} /><span>Homisuite Partner</span></div>
        <div className="login-copy">
          <p className="eyebrow">Nuova attività</p>
          <h1 id="signup-title">Registra la tua attività</h1>
          <p>Crea il tuo account: potrai cercare hotel con cui lavorare, o aspettare che siano loro a invitarti.</p>
        </div>
        <form className="login-form" onSubmit={handleSubmit}>
          <label>
            <span>Nome attività</span>
            <input value={name} onChange={(event) => setName(event.target.value)} required autoFocus />
          </label>

          <div className="kind-picker" role="radiogroup" aria-label="Di cosa si occupa principalmente">
            {KIND_OPTIONS.map((option) => {
              const Icon = option.icon
              const selected = kind === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`kind-option${selected ? ' is-selected' : ''}`}
                  onClick={() => setKind(option.value)}
                >
                  <Icon size={20} />
                  <strong>{option.label}</strong>
                  <span>{option.description}</span>
                </button>
              )
            })}
          </div>

          <label>
            <span>Il tuo nome e cognome</span>
            <input value={fullName} onChange={(event) => setFullName(event.target.value)} required />
          </label>
          <label>
            <span>Email</span>
            <input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label>
            <span>Password</span>
            <PasswordField required autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error ? <p className="login-error" role="alert">{error}</p> : null}
          <button className="login-submit" type="submit" disabled={pending}>{pending ? 'Registrazione…' : 'Crea account'}</button>
        </form>
        <p className="signup-switch">Hai già un account? <Link to="/">Accedi</Link></p>
      </section>
    </main>
  )
}
