import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { prefStorage } from '@/lib/storage-consent'

export type Theme = 'dark' | 'light'

// Dark is the app's native look, so it's the fallback when nothing is stored.
const DEFAULT_THEME: Theme = 'dark'
const THEME_STORAGE_KEY = 'stencil-theme'

// index.css overrides the light tokens in a .dark block, so theming is just
// whether that class is on <html>.
function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

function readStoredTheme(): Theme {
  try {
    const stored = prefStorage.getItem(THEME_STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : DEFAULT_THEME
  } catch {
    // Private mode / storage disabled — fall back rather than break the app.
    return DEFAULT_THEME
  }
}

const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Seeded from storage, not from the DOM: index.html's inline script has
  // already applied the same value, so the first render matches the paint.
  const [theme, setThemeState] = useState<Theme>(readStoredTheme)

  // Keeps the class honest if the value ever changes from outside setTheme
  // (a restored session, another tab writing the key).
  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next)
    applyTheme(next)
    try {
      prefStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Not being able to remember the choice shouldn't stop it applying now.
    }
  }, [])

  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within a ThemeProvider')
  return context
}
