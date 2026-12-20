/** Index of the next row for an arrow/Home/End key, or null when unhandled. */
export function nextTableRowIndex(current: number, count: number, key: string): number | null {
  if (count <= 0) return null
  const safeCurrent = current < 0 ? -1 : Math.min(current, count - 1)
  switch (key) {
    case 'ArrowDown':
      return safeCurrent < 0 ? 0 : (safeCurrent + 1) % count
    case 'ArrowUp':
      return safeCurrent <= 0 ? count - 1 : safeCurrent - 1
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

function visibleRows(table: HTMLTableElement): HTMLTableRowElement[] {
  const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows))
  return rows.filter((row) => row.closest('table') === table && row.getClientRects().length > 0)
}

/**
 * R381 table keyboard contract. Each data row set gets one Tab stop (a roving
 * row), ArrowUp/ArrowDown/Home/End move between its rows, and Enter/Space on a
 * focused row activates its first action control. Buttons and links inside the
 * rows keep their native Tab and Enter/Space behavior.
 */
export function installTableKeyboard(doc: Document = document): () => void {
  let syncTimer: number | null = null

  function syncTable(table: HTMLTableElement) {
    const rows = visibleRows(table)
    if (rows.length === 0) return
    if (!rows.some((row) => row.tabIndex === 0)) rows[0]!.tabIndex = 0
    for (const row of rows) {
      if (row.tabIndex !== 0) row.tabIndex = -1
    }
  }

  function syncAll() {
    for (const table of Array.from(doc.querySelectorAll<HTMLTableElement>('table'))) {
      syncTable(table)
    }
  }

  function scheduleSync() {
    if (syncTimer !== null) return
    syncTimer = window.setTimeout(() => {
      syncTimer = null
      syncAll()
    }, 50)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target
    if (!(target instanceof HTMLElement)) return
    if (target.matches('input, textarea, select, [contenteditable="true"]')) return
    const table = target.closest('table')
    if (!(table instanceof HTMLTableElement)) return
    const rows = visibleRows(table)
    if (rows.length === 0) return
    const currentRow = target.closest('tr')
    const currentIndex = currentRow instanceof HTMLTableRowElement ? rows.indexOf(currentRow) : -1

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      const nextIndex = nextTableRowIndex(currentIndex, rows.length, event.key)
      if (nextIndex === null) return
      event.preventDefault()
      rows.forEach((row, index) => {
        row.tabIndex = index === nextIndex ? 0 : -1
      })
      rows[nextIndex]!.focus()
      return
    }

    if ((event.key === 'Enter' || event.key === ' ') && currentRow instanceof HTMLTableRowElement && currentIndex >= 0 && target === currentRow) {
      const action = rows[currentIndex]!.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], [role="button"]:not([aria-disabled="true"])',
      )
      if (action) {
        event.preventDefault()
        action.click()
      }
    }
  }

  function onFocusIn(event: FocusEvent) {
    const target = event.target
    if (!(target instanceof HTMLTableRowElement)) return
    const table = target.closest('table')
    if (!(table instanceof HTMLTableElement)) return
    const rows = visibleRows(table)
    if (!rows.includes(target)) return
    rows.forEach((row) => {
      row.tabIndex = row === target ? 0 : -1
    })
  }

  const observer = new MutationObserver(scheduleSync)
  const root = doc.body ?? doc.documentElement
  if (root) observer.observe(root, { childList: true, subtree: true })
  doc.addEventListener('keydown', onKeyDown)
  doc.addEventListener('focusin', onFocusIn)
  syncAll()

  return () => {
    if (syncTimer !== null) window.clearTimeout(syncTimer)
    observer.disconnect()
    doc.removeEventListener('keydown', onKeyDown)
    doc.removeEventListener('focusin', onFocusIn)
  }
}
