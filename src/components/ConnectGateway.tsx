import { MEASURED } from '../facts'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { RichText } from './RichText'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/* Right half, top: the gateway profile's tool count and token cost. */
export function ConnectGateway() {
  const { t, lang } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return null
  const g = lazy.connect.gateway
  const gateway = MEASURED.manifest.gateway
  const num = (value: number) => formatNumber(value, lang)

  return (
    <div className="min-w-0">
      <div className="grid gap-x-10 gap-y-4 lg:grid-cols-12 lg:items-end">
        <div className="min-w-0 lg:col-span-7">
          <p className="t-mono text-brand-text">{g.eyebrow}</p>
          <h3 className="mt-1 t-body font-semibold text-fg">{g.title}</h3>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-4 border-t border-line pt-4 lg:col-span-5 lg:border-t-0 lg:pt-0">
          <div>
            <p className="t-h3 text-brand-text">{gateway.tools}</p>
            <p className="mt-0.5 t-body-sm text-fg">{g.toolsLabel}</p>
            <p className="mt-0.5 t-mono text-[12px] leading-[1.4] text-faint">{g.gatewayProfileLabel}</p>
          </div>
          <div>
            <p className="t-h3 text-brand-text">{num(gateway.tokens)}</p>
            <p className="mt-0.5 t-body-sm text-fg">{g.tokensLabel}</p>
            <p className="mt-0.5 t-mono text-[12px] leading-[1.4] text-faint">{g.manifestLabel}</p>
          </div>
        </div>
      </div>

      <p className="mt-4 max-w-[80ch] t-body-sm leading-[1.45] text-muted">
        <RichText text={g.body} codeClassName="t-mono text-fg" />
      </p>

      <p className="mt-2 t-mono text-[13px] leading-[1.5] break-words text-faint">
        {t.ui.source} ·{' '}
        <a href={g.source.href} target="_blank" rel="noreferrer" className={LINK}>
          {g.source.label}
        </a>{' '}
        · {lazy.mcpApps.date} · commit {MEASURED.ref}
      </p>
    </div>
  )
}
