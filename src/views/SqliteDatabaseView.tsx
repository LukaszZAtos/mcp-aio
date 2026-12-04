import { Database, Play, Plus, RefreshCw, Table2, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type { SqliteDatabaseSummary, SqliteQueryResult, SqliteSchemaView } from '../types'

interface SqliteDatabaseViewProps {
  refreshSignal: number
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function SqliteDatabaseView({ refreshSignal }: SqliteDatabaseViewProps) {
  const [databases, setDatabases] = useState<SqliteDatabaseSummary[]>([])
  const [selectedDb, setSelectedDb] = useState<string | null>(null)
  const [schema, setSchema] = useState<SqliteSchemaView | null>(null)
  const [loading, setLoading] = useState(true)
  const [schemaLoading, setSchemaLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [newDbName, setNewDbName] = useState('')
  const [confirmDeleteDb, setConfirmDeleteDb] = useState<string | null>(null)

  const [mode, setMode] = useState<'query' | 'execute'>('query')
  const [sqlText, setSqlText] = useState('SELECT name, type FROM sqlite_master WHERE type IN (\'table\', \'view\')')
  const [paramsJson, setParamsJson] = useState('[]')
  const [running, setRunning] = useState(false)
  const [queryResult, setQueryResult] = useState<SqliteQueryResult | null>(null)
  const [execResult, setExecResult] = useState<{ changes: number; lastInsertRowid: number | string; durationMs: number } | null>(null)

  const loadDatabases = useCallback(async () => {
    try {
      const res = await apiRequest<{ databases: SqliteDatabaseSummary[] }>('/api/sqlite/databases')
      const list = Array.isArray(res.databases) ? res.databases : []
      setDatabases(list)
      setSelectedDb((prev) => (prev && list.some((d) => d.name === prev) ? prev : list[0]?.name ?? null))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować listy baz SQLite.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadSchema = useCallback(async (dbName: string) => {
    setSchemaLoading(true)
    try {
      const res = await apiRequest<{ schema: SqliteSchemaView }>(`/api/sqlite/databases/${encodeURIComponent(dbName)}/schema`)
      setSchema(res.schema)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać schematu bazy SQLite.')
      setSchema(null)
    } finally {
      setSchemaLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadDatabases()
  }, [loadDatabases, refreshSignal])

  useEffect(() => {
    if (selectedDb) {
      void loadSchema(selectedDb)
    } else {
      setSchema(null)
    }
  }, [selectedDb, loadSchema])

  async function handleCreateDb(e: React.FormEvent) {
    e.preventDefault()
    if (!newDbName.trim()) return
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ database: SqliteDatabaseSummary }>('/api/sqlite/databases', {
        method: 'POST',
        body: { name: newDbName.trim() },
      })
      setNewDbName('')
      setSelectedDb(res.database.name)
      await loadDatabases()
      setFeedback(`Utworzono lokalną bazę SQLite "${res.database.name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć bazy danych.')
    }
  }

  async function handleDeleteDb(name: string) {
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/sqlite/databases/${encodeURIComponent(name)}`, { method: 'DELETE' })
      setConfirmDeleteDb(null)
      if (selectedDb === name) setSelectedDb(null)
      setQueryResult(null)
      setExecResult(null)
      await loadDatabases()
      setFeedback(`Usunięto bazę SQLite "${name}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć bazy danych.')
    }
  }

  async function handleRunSql() {
    if (!selectedDb || !sqlText.trim()) return
    setRunning(true)
    setError(null)
    setFeedback(null)
    setQueryResult(null)
    setExecResult(null)
    try {
      let params: unknown[] = []
      if (paramsJson.trim()) {
        const parsed = JSON.parse(paramsJson) as unknown
        if (!Array.isArray(parsed)) throw new Error('Parametry zapytania muszą być tablicą JSON (np. ["aktywny", 10]).')
        params = parsed
      }
      if (mode === 'query') {
        const res = await apiRequest<{ result: SqliteQueryResult }>(
          `/api/sqlite/databases/${encodeURIComponent(selectedDb)}/query`,
          { method: 'POST', body: { sql: sqlText, params, limit: 200 } },
        )
        setQueryResult(res.result)
      } else {
        const res = await apiRequest<{ result: { changes: number; lastInsertRowid: number | string; durationMs: number } }>(
          `/api/sqlite/databases/${encodeURIComponent(selectedDb)}/execute`,
          { method: 'POST', body: { sql: sqlText, params } },
        )
        setExecResult(res.result)
        await Promise.all([loadSchema(selectedDb), loadDatabases()])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania polecenia SQL.')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Lokalny Silnik Baz Danych SQLite</h2>
          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
            Izolowane bazy: {databases.length} · Parametryzowane zapytania (Node SQLite) · Zapisy agenta objęte Bramką Zgód
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadDatabases()
            if (selectedDb) void loadSchema(selectedDb)
          }}
          className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          aria-label="Odśwież bazy SQLite"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Databases & Schema Explorer */}
        <div className="lg:col-span-4 space-y-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Bazy danych</h3>
            </div>
            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2].map((i) => (
                  <div key={i} className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : databases.length === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Brak baz SQLite. Utwórz pierwszą bazę (np. <code className="font-mono">default</code> lub <code className="font-mono">analytics</code>).
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {databases.map((db) => (
                  <div
                    key={db.name}
                    className={`px-5 py-3 flex items-center justify-between gap-2 ${
                      selectedDb === db.name ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedDb(db.name)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <p className="text-xs font-mono font-semibold truncate">{db.name}.sqlite</p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {db.tablesCount} tabel · {formatBytes(db.bytes)} · {formatTimestamp(db.updatedAt)}
                      </p>
                    </button>
                    {confirmDeleteDb === db.name ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDb(db.name)}
                        className="px-2 py-1 text-[11px] rounded bg-red-600 text-white hover:bg-red-500 cursor-pointer"
                      >
                        Usuń
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDb(db.name)}
                        className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                        aria-label={`Usuń bazę ${db.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateDb(e)} className="p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2">
              <input
                type="text"
                required
                value={newDbName}
                onChange={(e) => setNewDbName(e.target.value)}
                placeholder="Nowa baza (np. default)"
                className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Utwórz</span>
              </button>
            </form>
          </section>

          {/* Schema Explorer */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Schemat tabel ({schema?.tables.length ?? 0})</h3>
            </div>
            {!selectedDb ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Wybierz bazę danych z listy powyżej.</p>
            ) : schemaLoading ? (
              <div className="p-4 space-y-2">
                <div className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ) : !schema || schema.tables.length === 0 ? (
              <div className="p-5 space-y-2 text-xs text-slate-500 dark:text-slate-400">
                <p>Baza <code className="font-mono">{selectedDb}</code> nie ma jeszcze żadnych tabel.</p>
                <button
                  type="button"
                  onClick={() => {
                    setMode('execute')
                    setSqlText(
                      'CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)',
                    )
                  }}
                  className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Wstaw przykładowy CREATE TABLE
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {schema.tables.map((t) => (
                  <div key={t.name} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('query')
                          setSqlText(`SELECT * FROM "${t.name.replace(/"/g, '""')}" LIMIT 50`)
                          setParamsJson('[]')
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        <Table2 className="w-3.5 h-3.5" />
                        <span>{t.name}</span>
                      </button>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {t.rowCount ?? '—'} wierszy
                      </span>
                    </div>
                    <div className="space-y-0.5 pl-5 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                      {t.columns.map((col) => (
                        <div key={col.name} className="flex items-center justify-between gap-2">
                          <span>
                            {col.name} {col.pk ? '· PK' : ''} {col.notnull ? '· NOT NULL' : ''}
                          </span>
                          <span className="text-slate-400">{col.type}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: SQL Query / Execute Workbench */}
        <section className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          {!selectedDb ? (
            <div className="py-12 text-center space-y-2 text-slate-500 dark:text-slate-400">
              <Database className="w-6 h-6 mx-auto" />
              <p className="text-xs">Wybierz lub utwórz bazę SQLite po lewej stronie, aby uruchamiać zapytania SQL.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold font-mono">{selectedDb}.sqlite</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Używaj symboli <code className="font-mono">?</code> dla bezpiecznego wiązania parametrów
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17]">
                  <button
                    type="button"
                    onClick={() => setMode('query')}
                    className={`px-3 py-1 text-xs rounded cursor-pointer ${
                      mode === 'query' ? 'bg-white dark:bg-[#111827] font-medium shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    Odczyt (SELECT)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('execute')}
                    className={`px-3 py-1 text-xs rounded cursor-pointer ${
                      mode === 'execute' ? 'bg-white dark:bg-[#111827] font-medium shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    Zapis / DDL
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <textarea
                  rows={5}
                  value={sqlText}
                  onChange={(e) => setSqlText(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  placeholder="SELECT * FROM tabela WHERE id = ?"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[200px]">
                    <label htmlFor="sql-params" className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Parametry pozycyjne (tablica JSON)
                    </label>
                    <input
                      id="sql-params"
                      type="text"
                      value={paramsJson}
                      onChange={(e) => setParamsJson(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={running || !sqlText.trim()}
                    onClick={() => void handleRunSql()}
                    className="self-end inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{running ? 'Wykonywanie…' : mode === 'query' ? 'Wykonaj SELECT' : 'Wykonaj zapis'}</span>
                  </button>
                </div>
              </div>

              {execResult && (
                <div className="p-3.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                  Zakończono zapis · Zmodyfikowane wiersze: {execResult.changes} · Ostatnie ID: {execResult.lastInsertRowid} · Czas: {execResult.durationMs} ms
                </div>
              )}

              {queryResult && (
                <div className="space-y-2">
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Zwrócono: {queryResult.rows.length} z {queryResult.rowCount} wierszy · Czas: {queryResult.durationMs} ms
                    {queryResult.truncated ? ' · ucięto do limitu' : ''}
                  </p>
                  {queryResult.rows.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-4">Zapytanie nie zwróciło żadnych wierszy.</p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md max-h-[380px]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-slate-500 dark:text-slate-400">
                            {queryResult.columns.map((col) => (
                              <th key={col} className="py-2 px-3 font-mono font-medium whitespace-nowrap">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                          {queryResult.rows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                              {queryResult.columns.map((col) => (
                                <td key={col} className="py-2 px-3 max-w-xs truncate">
                                  {row[col] === null || row[col] === undefined ? 'NULL' : String(row[col])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
