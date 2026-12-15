import { GATEWAY_FEATURE } from '../connect-tools'
import { MEASURED } from '../facts'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/* Right half, top: the gateway profile's tool count and token cost. */
export function ConnectGateway() {
  const gateway = MEASURED.manifest.gateway
  const full = MEASURED.manifest.full

  return (
    <div className="min-w-0">
      <p className="t-mono text-brand-text">{GATEWAY_FEATURE.eyebrow}</p>
      <h3 className="mt-1 t-body font-semibold text-fg">{GATEWAY_FEATURE.title}</h3>

      <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4">
        <div>
          <p className="t-h3 text-brand-text">{gateway.tools}</p>
          <p className="mt-0.5 t-body-sm text-fg">tools</p>
          <p className="mt-0.5 t-mono text-[12px] leading-[1.4] text-faint">gateway profile</p>
        </div>
        <div>
          <p className="t-h3 text-brand-text">{gateway.tokens.toLocaleString('en-US')}</p>
          <p className="mt-0.5 t-body-sm text-fg">tokens</p>
          <p className="mt-0.5 t-mono text-[12px] leading-[1.4] text-faint">tools/list manifest</p>
        </div>
      </div>

      <p className="mt-3 max-w-[56ch] t-body-sm leading-[1.45] text-muted">
        The recommended profile for every host exposes 3 tools —{' '}
        <span className="t-mono text-fg">code_mode_exec</span>,{' '}
        <span className="t-mono text-fg">tool_dispatch</span> and{' '}
        <span className="t-mono text-fg">tool_search</span> — and costs 1,153 tokens in tools/list. The full profile
        costs {full.tokens.toLocaleString('en-US')} tokens in the same measurement.
      </p>

      <p className="mt-2 t-mono text-[13px] leading-[1.5] break-words text-faint">
        source ·{' '}
        <a href={GATEWAY_FEATURE.source.href} target="_blank" rel="noreferrer" className={LINK}>
          {GATEWAY_FEATURE.source.label}
        </a>{' '}
        · {MEASURED.date} · commit {MEASURED.ref}
      </p>
    </div>
  )
}
