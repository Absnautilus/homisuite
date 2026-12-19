import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { fetchStaffContext, type StaffContext } from '@/lib/staff-api'

interface AuthContextValue {
  session: Session | null
  staff: StaffContext | null
  loading: boolean
  reloadStaff: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [staff, setStaff] = useState<StaffContext | null>(null)
  const [loading, setLoading] = useState(true)

  async function loadStaff() {
    try {
      setStaff(await fetchStaffContext(supabase))
    } catch {
      setStaff(null)
    }
  }

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      if (data.session) loadStaff().finally(() => active && setLoading(false))
      else setLoading(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession) {
        setLoading(true)
        loadStaff().finally(() => setLoading(false))
      } else {
        setStaff(null)
      }
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  return <AuthContext.Provider value={{ session, staff, loading, reloadStaff: loadStaff }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
