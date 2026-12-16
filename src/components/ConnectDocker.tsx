import { CONNECT_FACTS } from '../connect-content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { DockerCommands } from './DockerCommands'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/* Right half, bottom: the console image, its measured size and both run paths. */
export function ConnectDocker() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return null
  const d = lazy.connect.docker
  return (
    <div className="mt-8 border-t border-line pt-6">
      <h3 className="t-body font-semibold text-fg">{d.title}</h3>
      <p className="mt-1 max-w-[56ch] t-body-sm leading-[1.45] text-muted">{d.body}</p>

      <dl className="mt-4 grid border-t border-line">
        {d.facts.map((f) => (
          <div key={f.label} className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 border-b border-line py-2">
            <dt className="t-mono text-[12px] leading-[1.5] text-faint">{f.label}</dt>
            <dd className="min-w-0">
              <span className="t-body-sm font-semibold text-fg">{f.value}</span>
              <span className="mt-0.5 block t-mono text-[12px] leading-[1.45] text-muted">{f.note}</span>
            </dd>
          </div>
        ))}
      </dl>

      <DockerCommands />

      <p className="mt-2 t-body-sm leading-[1.45] text-faint">{d.note}</p>
      <p className="mt-3 t-mono text-[13px] leading-[1.5] break-words text-faint">
        {t.ui.source} ·{' '}
        {d.sources.map((s, i) => (
          <span key={s.href}>
            {i > 0 && ' · '}
            <a href={s.href} target="_blank" rel="noreferrer" className={LINK}>
              {s.label}
            </a>
          </span>
        ))}{' '}
        · {lazy.mcpApps.date} · commits {CONNECT_FACTS.dockerRefs}
      </p>
    </div>
  )
}
