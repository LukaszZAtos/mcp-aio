import { useEffect } from 'react'
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router'

import { ShortcutsOverlay, SignalOverlay } from './components/Overlays'
import { Toast } from './components/Toast'
import { isTypingTarget, overlayOpen } from './lib/motion'
import { TerminalProvider, useTerminal } from './lib/terminal'
import { Changelog } from './pages/Changelog'
import { Docs } from './pages/Docs'
import { Home } from './pages/Home'
import { NotFound } from './pages/NotFound'
import { Pricing } from './pages/Pricing'
import { Styleguide } from './pages/Styleguide'

/** Keys that work on every screen. Home adds its own (arrows, U, E, A, /). */
function GlobalKeys() {
  const navigate = useNavigate()
  const { cyclePhosphor, fx, setFx, openOverlay } = useTerminal()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (overlayOpen() || isTypingTarget(e)) return
      const go: Record<string, string> = { h: '/', d: '/docs', g: '/pricing', l: '/changelog' }
      const k = e.key.toLowerCase()
      if (go[k]) navigate(go[k])
      else if (k === 'c') cyclePhosphor()
      else if (k === 'f') setFx(!fx)
      else if (k === 'k') openOverlay('signal')
      else if (e.key === '?') openOverlay('shortcuts')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, cyclePhosphor, fx, setFx, openOverlay])
  return null
}

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export function App() {
  return (
    <TerminalProvider>
      <BrowserRouter>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-[var(--ph)] focus:px-3 focus:py-2 focus:text-[var(--ph-ink)]">
          SKIP TO CONTENT
        </a>
        <GlobalKeys />
        <ScrollTop />
        <Routes>
          <Route index element={<Home />} />
          <Route path="docs" element={<Docs />} />
          <Route path="docs/:slug" element={<Docs />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="changelog" element={<Changelog />} />
          <Route path="styleguide" element={<Styleguide />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        <ShortcutsOverlay />
        <SignalOverlay />
        <Toast />
      </BrowserRouter>
    </TerminalProvider>
  )
}
