import { __t } from '../lib/i18n'
import { Database, Play, Plus, RefreshCw, Table2, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { ListState, safeErrorMessage } from '../components/ListState'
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaladowac-listy-ve7sch'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-schematu-ywovpk'))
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
      setFeedback(__t('utworzono-lokalna-baze-sqlite-0-m8gqd2', { 0: res.database.name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-bazy-ufy9br'))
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
      setFeedback(__t('usunieto-baze-sqlite-0-qeyreb', { 0: name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-bazy-jfi6e3'))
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
        if (!Array.isArray(parsed)) throw new Error(__t('parametry-zapytania-musza-byc-tablica-mnkg0o'))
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
      setError(err instanceof Error ? err.message : __t('blad-wykonania-polecenia-sql-8fp4kb'))
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface border border-line rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">{__t('lokalny-silnik-baz-danych-sqlite-x133kn')}</h2>
          <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
            {__t('izolowane-bazy-ivk8t1')}{' '}{databases.length} {__t('parametryzowane-zapytania-node-sqlite-zapisy-eph9rn')}{' '}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadDatabases()
            if (selectedDb) void loadSchema(selectedDb)
          }}
          className="p-2 rounded-md border border-line hover:bg-raised cursor-pointer"
          aria-label={__t('odswiez-bazy-sqlite-qfbwam')}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => {
            void loadDatabases()
            if (selectedDb) void loadSchema(selectedDb)
          }}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Databases & Schema Explorer */}
        <div className="lg:col-span-4 space-y-6">
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line">
              <h3 className="text-sm font-semibold">{__t('bazy-danych-dm9hg6')}</h3>
            </div>
            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2].map((i) => (
                  <div key={i} className="h-10 rounded bg-raised animate-pulse" />
                ))}
              </div>
            ) : databases.length === 0 ? (
              <div className="p-4">
                <ListState
                  kind="empty"
                  message={__t('r352.empty.none')}
                  actionLabel={__t('r352.action.refresh')}
                  onAction={() => void loadDatabases()}
                />
              </div>
            ) : (
              <div className="divide-y divide-line">
                {databases.map((db) => (
                  <div
                    key={db.name}
                    className={`px-5 py-3 flex items-center justify-between gap-2 ${
                      selectedDb === db.name ? 'bg-accent-soft/70' : 'hover:bg-raised'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedDb(db.name)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <p className="text-xs font-mono font-semibold truncate">{db.name}.sqlite</p>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {db.tablesCount} {__t('tabel-8pvarc')}{' '}{formatBytes(db.bytes)} · {formatTimestamp(db.updatedAt)}
                      </p>
                    </button>
                    {confirmDeleteDb === db.name ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDb(db.name)}
                        className="px-2 py-1 text-xs rounded bg-danger text-on-accent hover:bg-danger cursor-pointer"
                      >
                        {__t('usun-t27asg')}</button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDb(db.name)}
                        className="p-1.5 text-muted-ink hover:text-danger cursor-pointer"
                        aria-label={__t('usun-baze-0-duiigu', { 0: db.name })}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateDb(e)} className="p-4 border-t border-line flex gap-2">
              <input aria-label={__t('odswiez-bazy-sqlite-qfbwam')}
                type="text"
                required
                value={newDbName}
                onChange={(e) => setNewDbName(e.target.value)}
                placeholder={__t('nowa-baza-np-default-skownu')}
                className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{__t('utworz-jh1f6q')}</span>
              </button>
            </form>
          </section>

          {/* Schema Explorer */}
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line">
              <h3 className="text-sm font-semibold">{__t('schemat-tabel-8wapag')}{schema?.tables.length ?? 0})</h3>
            </div>
            {!selectedDb ? (
              <p className="p-5 text-xs text-muted-ink">{__t('wybierz-baze-danych-z-listy-b3o6i3')}</p>
            ) : schemaLoading ? (
              <div className="p-4 space-y-2">
                <div className="h-10 rounded bg-raised animate-pulse" />
              </div>
            ) : !schema || schema.tables.length === 0 ? (
              <div className="p-5 space-y-2 text-xs text-muted-ink">
                <p>{__t('baza-58ti0p')}{' '}<code className="font-mono">{selectedDb}</code> {__t('nie-ma-jeszcze-zadnych-tabel-s3bnlk')}</p>
                <button
                  type="button"
                  onClick={() => {
                    setMode('execute')
                    setSqlText(
                      'CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)',
                    )
                  }}
                  className="text-accent hover:underline cursor-pointer"
                >
                  {__t('wstaw-przykladowy-create-table-49tilr')}</button>
              </div>
            ) : (
              <div className="divide-y divide-line max-h-96 overflow-y-auto">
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
                        className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-accent hover:underline cursor-pointer"
                      >
                        <Table2 className="w-3.5 h-3.5" />
                        <span>{t.name}</span>
                      </button>
                      <span className="text-xs font-mono tabular-nums text-muted-ink">
                        {t.rowCount ?? '—'} {__t('wierszy-9l9gju')}{' '}</span>
                    </div>
                    <div className="space-y-0.5 pl-5 text-xs font-mono text-ink">
                      {t.columns.map((col) => (
                        <div key={col.name} className="flex items-center justify-between gap-2">
                          <span>
                            {col.name} {col.pk ? '· PK' : ''} {col.notnull ? __t('not-null-9qrfdo') : ''}
                          </span>
                          <span className="text-muted-ink">{col.type}</span>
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
        <section className="lg:col-span-8 bg-surface border border-line rounded-lg p-5 space-y-4">
          {!selectedDb ? (
            <div className="py-12 text-center space-y-2 text-muted-ink">
              <Database className="w-6 h-6 mx-auto" />
              <p className="text-xs">{__t('wybierz-lub-utworz-baze-sqlite-1tt7uq')}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold font-mono">{selectedDb}.sqlite</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('uzywaj-symboli-9wv5ms')}{' '}<code className="font-mono">?</code> {__t('dla-bezpiecznego-wiazania-parametrow-qj2sp9')}{' '}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-raised">
                  <button
                    type="button"
                    onClick={() => setMode('query')}
                    className={`px-3 py-1 text-xs rounded cursor-pointer ${
                      mode === 'query' ? 'bg-surface font-medium shadow-sm' : 'text-muted-ink'
                    }`}
                  >
                    {__t('odczyt-select-u5gm55')}</button>
                  <button
                    type="button"
                    onClick={() => setMode('execute')}
                    className={`px-3 py-1 text-xs rounded cursor-pointer ${
                      mode === 'execute' ? 'bg-surface font-medium shadow-sm' : 'text-muted-ink'
                    }`}
                  >
                    {__t('zapis-ddl-wv0xx1')}</button>
                </div>
              </div>

              <div className="space-y-3">
                <textarea
                  rows={5}
                  value={sqlText}
                  onChange={(e) => setSqlText(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs font-mono rounded-md bg-raised border border-line"
                  placeholder={__t('select-from-tabela-where-id-5igqn8')}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[200px]">
                    <label htmlFor="sql-params" className="block text-xs text-muted-ink mb-1">
                      {__t('parametry-pozycyjne-tablica-json-k96m9u')}</label>
                    <input aria-label={__t('parametry-pozycyjne-tablica-json-k96m9u')}
                      id="sql-params"
                      type="text"
                      value={paramsJson}
                      onChange={(e) => setParamsJson(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={running || !sqlText.trim()}
                    onClick={() => void handleRunSql()}
                    className="self-end inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{running ? __t('wykonywanie-nx9y64') : mode === 'query' ? __t('wykonaj-select-e47l24') : __t('wykonaj-zapis-ux6q0n')}</span>
                  </button>
                </div>
              </div>

              {execResult && (
                <div className="p-3.5 rounded-md bg-ok-soft border border-ok-soft text-xs font-mono tabular-nums text-ink">
                  {__t('zakonczono-zapis-zmodyfikowane-wiersze-uwqijn')}{' '}{execResult.changes} {__t('ostatnie-id-axvgvq')}{' '}{execResult.lastInsertRowid} {__t('czas-ll12uv')}{' '}{execResult.durationMs} ms
                </div>
              )}

              {queryResult && (
                <div className="space-y-2">
                  <p className="text-xs font-mono tabular-nums text-muted-ink">
                    {__t('zwrocono-z0moo2')}{' '}{queryResult.rows.length} z {queryResult.rowCount} {__t('wierszy-czas-hyvvfe')}{' '}{queryResult.durationMs} ms
                    {queryResult.truncated ? __t('ucieto-do-limitu-5z5mla') : ''}
                  </p>
                  {queryResult.rows.length === 0 ? (
                    <p className="text-xs text-muted-ink py-4">{__t('zapytanie-nie-zwrocilo-zadnych-wierszy-vohqrx')}</p>
                  ) : (
                    <div className="overflow-x-auto border border-line rounded-md max-h-[380px]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-line bg-raised text-muted-ink">
                            {queryResult.columns.map((col) => (
                              <th key={col} className="py-2 px-3 font-mono font-medium whitespace-nowrap">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line font-mono tabular-nums">
                          {queryResult.rows.map((row, idx) => (
                            <tr key={idx} className="hover:bg-raised">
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
