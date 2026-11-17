import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { queryClient } from '@/lib/query-client'

// supabase-js persists and refreshes the session itself.
interface AuthContextValue {
  session: Session | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  // The user id the cache belongs to. When it changes, every cached query is
  // dropped so the new user never sees the previous user's data. Token
  // refreshes keep the same id, so they don't clear it.
  const cachedUserId = useRef<string | undefined>(undefined)

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => {
        cachedUserId.current = data.session?.user.id
        setSession(data.session)
      })
      // A corrupt stored session or blocked storage can reject here. Treat it
      // as no session so the sign-in page appears instead of a stuck spinner.
      .catch(() => setSession(null))
      .finally(() => setLoading(false))
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user.id
      if (cachedUserId.current !== nextUserId) {
        queryClient.clear()
        cachedUserId.current = nextUserId
      }
      setSession(nextSession)
    })
    return () => subscription.unsubscribe()
  }, [])

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (!error) return { error: null }
    if (error.message.toLowerCase().includes('invalid login credentials')) {
      return { error: 'Invalid email or password.' }
    }
    return { error: error.message }
  }

  async function signOut() {
    // supabase-js returns the error rather than throwing. Rethrow so the shell
    // can reset its sign-out animation and show the failure.
    const { error } = await supabase.auth.signOut()
    if (error) throw new Error(error.message)
  }

  return (
    <AuthContext.Provider value={{ session, loading, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
