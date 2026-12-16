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
      <p className="t-mono text-brand-text">{g.eyebrow}</p>
      <h3 className="mt-1 t-body font-semibold text-fg">{g.title}</h3>

      <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4">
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

      <p className="mt-3 max-w-[56ch] t-body-sm leading-[1.45] text-muted">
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
