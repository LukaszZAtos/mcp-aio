import { useState } from 'react'
import { Activity } from 'lucide-react'
import { apiRequest, ApiRequestError } from '../lib/api'
import { __t } from '../lib/i18n'

const messages = {
  empty: 'probe.empty', unreadable: 'probe.unreadable', noRepo: 'probe.noRepo',
  noHead: 'probe.noHead', gitError: 'probe.gitError', detected: 'probe.detected',
  match: 'probe.match', mismatch: 'probe.mismatch', access: 'probe.access',
  offline: 'probe.offline', rate: 'probe.rate', invalid: 'probe.invalid',
} as const
type Report = { state: keyof typeof messages; revision?: string; attempt?: string }

export function WorkspaceProbe() {
  const [value, setValue] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [checking, setChecking] = useState(false)
  const check = async () => {
    const revision = value.trim()
    if (revision && !/^[a-f0-9]{40}$/i.test(revision)) {
      setReport({ state: 'invalid' })
      return
    }
    setChecking(true)
    setReport(null)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const url = '/api/workspace/diagnostics' + (revision ? '?revision=' + revision : '')
      const result = await apiRequest<Report>(url, { signal: controller.signal })
      if (!Object.hasOwn(messages, result.state) || !result.attempt) throw new Error()
      setReport(result)
    } catch (error) {
      const status = error instanceof ApiRequestError ? error.status : 0
      setReport({ state: status === 401 || status === 403 ? 'access' : status === 429 ? 'rate' : 'offline' })
    } finally {
      clearTimeout(timer)
      setChecking(false)
    }
  }
  return (
    <section data-card="panel" className="bg-surface border border-line rounded-lg p-3 space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Activity size={16} />{__t('probe.title')}</h2>
      <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (!checking) void check() }}>
        <label className="block text-xs text-ink">
          {__t('probe.label')}
          <input className="block w-full mt-1 rounded-md bg-raised border border-line p-2 font-mono" autoComplete="off"
            disabled={checking} spellCheck={false} value={value} onChange={(event) => { setValue(event.target.value); setReport(null) }} />
        </label>
        <button disabled={checking} type="submit" className="text-xs border border-line rounded-md px-3 py-1.5 hover:bg-raised cursor-pointer">
          {checking ? __t('r130.checking') : __t('probe.check')}
        </button>
      </form>
      <div role="status" aria-live="polite" className="text-xs space-y-1 break-all">
        {report && <>
          <p className={report.state === 'match' || report.state === 'detected' ? 'text-ink' : 'text-danger'}>{__t(messages[report.state])}</p>
          {report.revision && <code className="block">{report.revision}</code>}
          {report.attempt && <span className="block">{__t('probe.attempt')} <code>{report.attempt}</code></span>}
        </>}
      </div>
    </section>
  )
}
