import type { CSSProperties } from 'react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { MCP_APPS, MCP_APPS_HEAD, MCP_APPS_SOURCE } from '../mcp-apps-content'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CODE = 't-mono text-fg'

/*
  Layout: gallery. Three read-only tools that ship a self-contained HTML view
  for MCP Apps hosts. The exact documents from console/agent-env-mcp-server are
  rendered in sandboxed frames and fed sample payloads over postMessage. Below
  lg each frame keeps a 680 px viewport and scrolls sideways inside its card.
*/
export function McpApps() {
  return (
    <section id="mcp-apps" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="mcp-apps-title">
      <Container>
        <SectionHeading id="mcp-apps-title" eyebrow={MCP_APPS_HEAD.eyebrow} title={MCP_APPS_HEAD.title} sub={MCP_APPS_HEAD.sub} />

        <div className="col-span-12 mt-10 border-t border-line pt-10">
          <div className="grid gap-x-10 gap-y-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <p className="t-mono text-brand-text">io.modelcontextprotocol/ui · spec 2026-01-26</p>
              <h3 className="mt-1 t-body font-semibold text-fg">Three read-only tools, three views</h3>
              <p className="mt-3 max-w-[72ch] t-body-sm leading-[1.55] text-muted">
                An MCP Apps host must declare the <span className={CODE}>text/html;profile=mcp-app</span> extension under{' '}
                <span className={CODE}>io.modelcontextprotocol/ui</span> in its capabilities; then the{' '}
                <span className={CODE}>mcp_apps_*</span> tools list a <span className={CODE}>ui://mcp-aio/...</span>{' '}
                resource that the client renders in a sandboxed frame. A host that does not declare it gets the same
                three read-only tools and the same structured data as plain text, which is the fallback. Set{' '}
                <span className={CODE}>AGENT_ENV_MCP_APPS=off</span> on the server to strip every view for all hosts;
                the tools stay registered and keep working.
              </p>
            </div>

            <div className="min-w-0 lg:col-span-4">
              <ul className="grid border-t border-line">
                {MCP_APPS.map((app) => (
                  <li key={app.id} className="border-b border-line py-2.5">
                    <p className="t-mono text-[13px] break-all text-fg">{app.tool}</p>
                    <p className="mt-0.5 t-mono text-[11px] break-all text-faint">{app.uri}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 t-mono leading-[1.5] break-words text-faint">
                All three load no external assets: inline CSS and JS only, with a CSP meta tag and reduced-motion rules.
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-6">
            {MCP_APPS.map((app) => (
              <figure key={app.id} className="min-w-0 rounded-card bg-page p-3 ring-1 ring-inset ring-line-strong">
                <figcaption className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 pb-3">
                  <span className="min-w-0">
                    <span className="block t-mono text-[13px] break-all text-fg">{app.tool}</span>
                    <span className="mt-0.5 block t-mono text-[11px] break-all text-faint">{app.uri}</span>
                  </span>
                  <span className="shrink-0 rounded-full border border-line-strong px-2 py-0.5 t-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                    Sample data
                  </span>
                </figcaption>
                <div
                  className="overflow-x-auto overscroll-x-contain"
                  style={{ '--frame-height': `${app.height}px`, '--frame-height-wide': `${app.heightWide}px` } as CSSProperties}
                >
                  <iframe
                    title={app.title}
                    srcDoc={app.html}
                    sandbox="allow-scripts"
                    loading="lazy"
                    className="block h-[var(--frame-height)] w-[680px] max-w-none rounded-[8px] border border-line bg-[#0d0703] lg:h-[var(--frame-height-wide)] lg:w-full"
                    onLoad={(event) => {
                      event.currentTarget.contentWindow?.postMessage(
                        { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: app.data } },
                        '*',
                      )
                    }}
                  />
                </div>
                <p className="mt-2 t-mono text-[10px] text-faint lg:hidden">swipe sideways for the full view</p>
                <p className="mt-3 t-body-sm leading-[1.45] text-muted">{app.caption}</p>
              </figure>
            ))}
          </div>

          <p className="mt-5 t-mono leading-[1.5] break-words text-faint">
            sample data · exact view HTML from{' '}
            <a href={MCP_APPS_SOURCE.views.href} target="_blank" rel="noreferrer" className={LINK}>
              {MCP_APPS_SOURCE.views.label}
            </a>{' '}
            and{' '}
            <a href={MCP_APPS_SOURCE.resources.href} target="_blank" rel="noreferrer" className={LINK}>
              {MCP_APPS_SOURCE.resources.label}
            </a>{' '}
            · docs ·{' '}
            <a href={MCP_APPS_SOURCE.docs.href} target="_blank" rel="noreferrer" className={LINK}>
              {MCP_APPS_SOURCE.docs.label}
            </a>{' '}
            · {MCP_APPS_SOURCE.date} · commit {MCP_APPS_SOURCE.ref}
          </p>
        </div>
      </Container>
    </section>
  )
}
