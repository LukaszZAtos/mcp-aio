import { useEffect, useRef } from 'react'

import { isPaletteShortcut } from './palette-search'

/**
 * Cmd/Ctrl+K toggles the console search from anywhere, including a text field,
 * because that is where a user types when they want to jump somewhere else.
 */
export function usePaletteShortcut(onToggle: () => void): void {
  const toggleRef = useRef(onToggle)
  toggleRef.current = onToggle
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return
      event.preventDefault()
      toggleRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
