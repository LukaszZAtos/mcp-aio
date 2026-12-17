import { Bookmark, Check, Plus, RefreshCw, Star, Trash2, X } from 'lucide-react'
import { useState } from 'react'

import type { SavedInteractionQuery, SavedInteractionQueryFilters } from '../types'

interface InteractionSavedQueriesBarProps {
  savedQueries: SavedInteractionQuery[]
  loading: boolean
  error: string | null
  activeQueryId: string | null
  hasSaveableCriteria: boolean
  activeSummaryLabel: string
  currentFilters: SavedInteractionQueryFilters
  onApply: (query: SavedInteractionQuery) => void
  onSaveNew: (input: {
    name: string
    description: string
    pinned: boolean
    filters: SavedInteractionQueryFilters
  }) => Promise<void>
  onUpdateActive: (queryId: string, filters: SavedInteractionQueryFilters) => Promise<void>
  onTogglePin: (query: SavedInteractionQuery) => Promise<void>
  onDelete: (queryId: string) => Promise<void>
}

export function InteractionSavedQueriesBar({
  savedQueries,
  loading,
  error,
  activeQueryId,
  hasSaveableCriteria,
  activeSummaryLabel,
  currentFilters,
  onApply,
  onSaveNew,
  onUpdateActive,
  onTogglePin,
  onDelete,
}: InteractionSavedQueriesBarProps) {
  const [showSaveForm, setShowSaveForm] = useState<boolean>(false)
  const [nameInput, setNameInput] = useState<string>('')
  const [descInput, setDescInput] = useState<string>('')
  const [pinInput, setPinInput] = useState<boolean>(true)
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const activeQuery = savedQueries.find((q) => q.id === activeQueryId) ?? null

  async function handleSubmitSave(ev: React.FormEvent) {
    ev.preventDefault()
    const cleanName = nameInput.trim()
    if (cleanName.length < 2) {
      setFormError('Wpisz nazwę zapytania (min. 2 znaki).')
      return
    }
    setSubmitting(true)
    setFormError(null)
    try {
      await onSaveNew({
        name: cleanName,
        description: descInput.trim(),
        pinned: pinInput,
        filters: currentFilters,
      })
      setNameInput('')
      setDescInput('')
      setShowSaveForm(false)
      setSavedNotice(`Zapisano zapytanie „${cleanName}”.`)
      window.setTimeout(() => setSavedNotice(null), 2600)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zapisać zapytania.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleOverwriteActive() {
    if (!activeQuery) return
    setBusyId(activeQuery.id)
    setFormError(null)
    try {
      await onUpdateActive(activeQuery.id, currentFilters)
      setSavedNotice(`Zaktualizowano filtry w „${activeQuery.name}”.`)
      window.setTimeout(() => setSavedNotice(null), 2600)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zaktualizować zapytania.')
    } finally {
      setBusyId(null)
    }
  }

  async function handlePinClick(query: SavedInteractionQuery) {
    setBusyId(query.id)
    try {
      await onTogglePin(query)
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteConfirm(queryId: string) {
    setBusyId(queryId)
    try {
      await onDelete(queryId)
      setConfirmDeleteId(null)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bookmark className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Ulubione i zapisane zapytania
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            ({savedQueries.length})
          </span>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
              <Check className="w-3 h-3" aria-hidden="true" />
              {savedNotice}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeQuery && (
            <button
              type="button"
              disabled={busyId === activeQuery.id}
              onClick={() => void handleOverwriteActive()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              title="Nadpisz aktywne zapisane zapytanie bieżącym stanem filtrów i fraz podświetlania"
            >
              <RefreshCw className={`w-3 h-3 ${busyId === activeQuery.id ? 'animate-spin' : ''}`} />
              Nadpisz „{activeQuery.name}”
            </button>
          )}
          <button
            type="button"
            aria-expanded={showSaveForm}
            onClick={() => {
              setShowSaveForm((prev) => !prev)
              setFormError(null)
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap cursor-pointer transition-colors ${
              showSaveForm
                ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Zapisz bieżące zapytanie
          </button>
        </div>
      </div>

      {/* Inline Save Query Form */}
      {showSaveForm && (
        <form
          onSubmit={(ev) => void handleSubmitSave(ev)}
          className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-4">
              <label
                htmlFor="ilog-save-query-name"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Nazwa zapytania
              </label>
              <input
                id="ilog-save-query-name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                placeholder="np. Wolne wywołania memory + timeout"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                disabled={submitting}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="ilog-save-query-desc"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Opis (opcjonalnie)
              </label>
              <input
                id="ilog-save-query-desc"
                type="text"
                maxLength={240}
                placeholder="Kiedy używać tego widoku audytowego…"
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                disabled={submitting}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="sm:col-span-3 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={pinInput}
                  onChange={(e) => setPinInput(e.target.checked)}
                  disabled={submitting}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                />
                <span>Ulubione</span>
              </label>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSaveForm(false)}
                  disabled={submitting}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={submitting || nameInput.trim().length < 2}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {submitting ? 'Zapisywanie…' : 'Zapisz'}
                </button>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Zapisywany zakres:{' '}
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {hasSaveableCriteria ? activeSummaryLabel : 'Domyślny widok (wszystkie logi)'}
            </span>
          </div>

          {formError && (
            <div role="alert" className="text-[11px] text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}
        </form>
      )}

      {error && (
        <div role="alert" className="text-[11px] text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {/* Saved Queries Strip */}
      {loading && savedQueries.length === 0 ? (
        <div className="text-xs text-slate-500 dark:text-slate-400">Ładowanie zapisanych zapytań…</div>
      ) : savedQueries.length === 0 ? (
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Brak zapisanych zapytań. Ustaw filtr globalny, statusy, progi lub frazy podświetlania i kliknij „Zapisz bieżące zapytanie”, aby wracać do nich jednym kliknięciem.
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2" role="list" aria-label="Lista zapisanych zapytań">
          {savedQueries.map((sq) => {
            const isActive = sq.id === activeQueryId
            const isConfirmingDelete = confirmDeleteId === sq.id
            const phrasesCount = sq.filters.highlightPhrases?.length ?? 0
            return (
              <div
                key={sq.id}
                role="listitem"
                className={`inline-flex items-center rounded-md border text-xs transition-colors ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                    : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <button
                  type="button"
                  disabled={busyId === sq.id}
                  onClick={() => void handlePinClick(sq)}
                  aria-label={sq.pinned ? `Odepnij ulubione zapytanie ${sq.name}` : `Przypnij ulubione zapytanie ${sq.name}`}
                  title={sq.pinned ? 'Odepnij z ulubionych' : 'Przypnij do ulubionych'}
                  className="pl-2 pr-1 py-1.5 text-slate-400 hover:text-amber-500 cursor-pointer"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      sq.pinned ? 'fill-amber-400 text-amber-500 dark:fill-amber-400 dark:text-amber-400' : ''
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => onApply(sq)}
                  title={sq.description || `Zastosuj zapytanie „${sq.name}”`}
                  className="px-1.5 py-1.5 text-left font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <span className="max-w-[180px] truncate">{sq.name}</span>
                  {phrasesCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums opacity-75">
                      · {phrasesCount} fraz
                    </span>
                  )}
                  {sq.usageCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums opacity-65">
                      · {sq.usageCount}×
                    </span>
                  )}
                </button>

                {isConfirmingDelete ? (
                  <span className="inline-flex items-center gap-1 pr-1.5 pl-1 border-l border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      disabled={busyId === sq.id}
                      onClick={() => void handleDeleteConfirm(sq.id)}
                      className="text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline px-1 cursor-pointer"
                    >
                      Usuń
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      aria-label="Anuluj usuwanie"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === sq.id}
                    onClick={() => setConfirmDeleteId(sq.id)}
                    aria-label={`Usuń zapisane zapytanie ${sq.name}`}
                    title="Usuń zapisane zapytanie"
                    className="pr-2 pl-1 py-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
