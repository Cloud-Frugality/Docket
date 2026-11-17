import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App.tsx'
import { queryClient } from '@/lib/query-client'
import { AuthProvider } from '@/context/auth-context'
import { ThemeProvider } from '@/context/theme-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { startDiagnostics } from '@/lib/diagnostics'
import { RootErrorBoundary } from '@/components/shared/error-boundary'

// Opt-in only (?diag=1), for chasing navigation stalls.
startDiagnostics()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Above every provider, so a crash in the shell, the MFA gate or a
        sign-in screen gets a reload screen rather than a blank page. */}
    <RootErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          {/* Without disableHoverableContent tooltips linger as the pointer
              moves away, and none of ours have interactive content. */}
          <TooltipProvider delayDuration={200} disableHoverableContent>
            <App />
          </TooltipProvider>
          <Toaster />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
    </RootErrorBoundary>
  </StrictMode>,
)
