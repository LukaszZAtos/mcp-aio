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
        </div>
      </Container>
    </section>
  )
}
