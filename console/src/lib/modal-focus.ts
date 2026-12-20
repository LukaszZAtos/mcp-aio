import { useEffect, useRef, type RefObject } from 'react'

export const FOCUSABLE_SELECTOR =
  'a[href], area[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])'

/** Visible, enabled controls inside a dialog, in DOM order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') return false
    if (element.tabIndex < 0) return false
    return element.getClientRects().length > 0
  })
}

/**
 * R381 dialog keyboard contract: focus moves into the dialog, Tab/Shift+Tab
 * stay inside it, Escape closes it, and focus returns to the opener on close.
 */
export function useModalFocus(
  open: boolean,
  onClose: () => void,
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>,
): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const openerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    const active = document.activeElement
    openerRef.current = active instanceof HTMLElement ? active : null

    const timer = window.setTimeout(() => {
      const root = containerRef.current
      if (!root) return
      const preferred = initialFocusRef?.current
      if (preferred && root.contains(preferred)) {
        preferred.focus()
        return
      }
      const items = focusableIn(root)
      if (items.length > 0) {
        items[0]!.focus()
      } else {
        root.tabIndex = -1
        root.focus()
      }
    }, 0)

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const root = containerRef.current
      if (!root) return
      const items = focusableIn(root)
      if (items.length === 0) {
        event.preventDefault()
        root.tabIndex = -1
        root.focus()
        return
      }
      const first = items[0]!
      const last = items[items.length - 1]!
      const current = document.activeElement
      if (event.shiftKey) {
        if (current === first || !root.contains(current)) {
          event.preventDefault()
          last.focus()
        }
      } else if (current === last || !root.contains(current)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown, true)
      const opener = openerRef.current
      if (opener && opener.isConnected) opener.focus()
    }
  }, [open, containerRef, initialFocusRef])
}
