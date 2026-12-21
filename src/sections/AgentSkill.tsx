import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import skill from '../agent-skill.generated.json'

const DATA = skill
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

type Pickup = {
  id: string
  kind: string
  path: string
  hosts?: string[]
  alsoReadBy?: string[]
  methods?: string[]
}
const PICKUP = DATA.pickup as unknown as Pickup[]

/*
  Layout: split. The repository ships one standard Agent Skill (.agents and
  .claude copies, served as skill://mcp-aio/mcp-aio/SKILL.md). It tells an
  agent how to connect with zero config, start on the gateway profile and find
  tools with tool_search. Skill bytes, pickup paths, host lists, methods, tool,
  group and profile counts all come from src/agent-skill.generated.json,
  checked against the skill files and console/docs/agent-skill.md.
*/
export function AgentSkill() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="agent-skill" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const c = lazy.agentSkill
  const folderHosts = new Set<string>()
  for (const item of PICKUP) for (const host of item.hosts ?? []) folderHosts.add(host)
  const tools = [
    DATA.server.searchTool,
    DATA.server.describeTool,
    DATA.server.dispatchTool,
    DATA.server.codeModeTool,
  ]

  return (
    <section id="agent-skill" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="agent-skill-title" data-agent-skill>
      <Container>
        <SectionHeading
          id="agent-skill-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.server.tools, DATA.server.groups, DATA.server.profiles, DATA.server.gatewayTools, DATA.server.defaultProfile)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6" data-agent-skill-learn>
            <h3 className="t-body font-semibold text-fg">{c.learnTitle}</h3>
            <p className="mt-1.5 max-w-[76ch] break-words t-body-sm leading-[1.45] text-muted">{c.learnIntro}</p>
            <ol className="mt-4 grid gap-3">
              {c.learnPoints.map((point, index) => (
                <li
                  key={point.title}
                  data-agent-skill-point={index + 1}
                  className="min-w-0 rounded-card border border-line bg-page p-4 sm:p-5"
                >
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="font-mono text-[12px] text-brand-text">{String(index + 1).padStart(2, '0')}</span>
                    <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{point.title}</h4>
                  </div>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{point.body}</p>
                  {index === 0 ? (
                    <div className="mt-3 grid min-w-0 gap-1.5 border-t border-line pt-3">
                      <code
                        data-agent-skill-endpoint
                        className="inline-block max-w-full break-all rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.5] text-brand-text"
                      >
                        {DATA.server.endpoint}
                      </code>
                      <code
                        data-agent-skill-stdio
                        className="inline-block max-w-full break-all rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.5] text-soft"
                      >
                        {DATA.server.stdioCommand}
                      </code>
                    </div>
                  ) : null}
                  {index === 1 ? (
                    <p className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5 border-t border-line pt-3">
                      <span className="rounded-full border border-line-strong bg-raised px-2 py-0.5 font-mono text-[11px] text-brand-text" data-agent-skill-default-profile>
                        {DATA.server.defaultProfile}
                      </span>
                      <span className="t-mono text-[11px] text-faint">
                        {DATA.server.gatewayTools} / {DATA.server.tools} · {DATA.server.profiles}
                      </span>
                    </p>
                  ) : null}
                  {index === 2 ? (
                    <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5 border-t border-line pt-3">
                      {tools.map((tool) => (
                        <li
                          key={tool}
                          data-agent-skill-tool={tool}
                          className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft"
                        >
                          {tool}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>

          <div className="min-w-0 lg:col-span-6" data-agent-skill-pickups>
            <h3 className="t-body font-semibold text-fg">{c.pathsTitle}</h3>
            <p className="mt-1.5 max-w-[76ch] break-words t-body-sm leading-[1.45] text-muted">
              {c.pathsIntro(PICKUP.length, folderHosts.size)}
            </p>
            <ul className="mt-4 grid gap-3">
              {PICKUP.map((item, index) => {
                const copy = c.pickup[item.id as keyof typeof c.pickup]
                return (
                  <li
                    key={item.id}
                    data-agent-skill-pickup={item.id}
                    className="min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{copy.title}</h4>
                      <span className="font-mono text-[11px] text-faint">{String(index + 1).padStart(2, '0')}</span>
                    </div>
                    {item.kind === 'folder' ? (
                      <a
                        href={`${REPO}/blob/main/${item.path}`}
                        target="_blank"
                        rel="noreferrer"
                        data-agent-skill-path={item.path}
                        className={`mt-1.5 inline-block max-w-full break-all t-mono text-[12px] leading-[1.5] text-brand-text ${LINK}`}
                      >
                        {item.path}
                      </a>
                    ) : (
                      <code
                        data-agent-skill-path={item.path}
                        className="mt-1.5 inline-block max-w-full break-all rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[12px] leading-[1.5] text-brand-text"
                      >
                        {item.path}
                      </code>
                    )}
                    <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{copy.body}</p>
                    {item.hosts ? (
                      <div className="mt-3 border-t border-line pt-2.5">
                        <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{copy.hostsLabel}</p>
                        <ul className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
                          {item.hosts.map((host) => (
                            <li
                              key={host}
                              data-agent-skill-host={host}
                              className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft"
                            >
                              {host}
                            </li>
                          ))}
                        </ul>
                        {item.alsoReadBy ? (
                          <p className="mt-1.5 break-words t-mono text-[11px] text-faint">
                            {copy.compatLabel}: {item.alsoReadBy.join(', ')}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    {item.methods ? (
                      <div className="mt-3 border-t border-line pt-2.5">
                        <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{copy.hostsLabel}</p>
                        <ul className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
                          {item.methods.map((method) => (
                            <li
                              key={method}
                              data-agent-skill-method={method}
                              className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft"
                            >
                              {method}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 break-words t-mono text-[11px] leading-[1.5] text-faint" data-agent-skill-package>
              {c.packageNote(DATA.skill.packagePath)}
            </p>
            <div className="mt-5 min-w-0 rounded-card border border-line bg-page p-5 sm:p-6" data-agent-skill-honesty>
              <h3 className="break-words t-body font-semibold text-fg">{c.honestTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.honestBody}</p>
            </div>
          </div>
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a
            href={`${REPO}/blob/main/${DATA.docs}`}
            target="_blank"
            rel="noreferrer"
            data-agent-skill-docs
            className={`${LINK} break-words`}
          >
            {DATA.docs}
          </a>
        </p>
      </Container>
    </section>
  )
}
