import { ConnectDocker } from '../components/ConnectDocker'
import { ConnectGateway } from '../components/ConnectGateway'
import { ConnectHosts } from '../components/ConnectHosts'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: duo. The gateway profile runs as a full-width strip above the two
  columns: host configs in their native syntax on the left, the Docker image on
  the right. Every snippet is a ready file from console/docs/hosts/*.md; both
  halves link back to their sources.
*/
export function Connect() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="connect" className="scroll-mt-24 band-page rhythm-short" aria-busy="true" />
  const c = lazy.connect.head
  const recipe = lazy.connect.recipe
  return (
    <section id="connect" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="connect-title">
      <Container>
        <SectionHeading id="connect-title" eyebrow={c.eyebrow} title={c.title} sub={c.sub} />

        <div className="col-span-12 mt-10 border-t border-line pt-10">
          <ConnectGateway />
          <div className="mt-10 grid gap-x-10 gap-y-12 border-t border-line pt-10 lg:grid-cols-2">
            <ConnectHosts />
            <div className="min-w-0">
              <ConnectDocker />
            </div>
          </div>
          <div className="mt-10 grid min-w-0 gap-x-10 gap-y-5 border-t border-line pt-8 lg:grid-cols-12" data-github-recipe>
            <div className="min-w-0 lg:col-span-4">
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{recipe.eyebrow}</p>
              <h3 className="mt-2 break-words t-h3 text-fg">{recipe.title}</h3>
              <p className="mt-2 break-words t-mono text-[12px] leading-[1.5] text-faint">{recipe.note}</p>
            </div>
            <div className="min-w-0 lg:col-span-8">
              <p className="max-w-[72ch] break-words t-body-sm leading-[1.5] text-muted">{recipe.intro}</p>
              <ol className="mt-3 grid gap-2">
                {recipe.points.map((point, index) => (
                  <li key={point} className="grid grid-cols-[1.8rem_minmax(0,1fr)] gap-2 t-body-sm leading-[1.45] text-soft">
                    <span aria-hidden className="font-mono text-[12px] text-brand-text">{String(index + 1).padStart(2, '0')}</span>
                    <span className="min-w-0 break-words">{point}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 break-words t-mono text-[12px] leading-[1.5] text-faint">
                <a href={recipe.href} target="_blank" rel="noreferrer" className="break-words underline decoration-line-strong underline-offset-4 hover:text-brand-text">
                  {recipe.linkLabel}
                </a>
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
