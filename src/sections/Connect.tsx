import { ConnectDocker } from '../components/ConnectDocker'
import { ConnectGateway } from '../components/ConnectGateway'
import { ConnectHosts } from '../components/ConnectHosts'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { CONNECT_HEAD } from '../connect-content'

/*
  Layout: duo. On the left the six host configs in their native syntax, on the
  right the gateway profile and the Docker image. Every snippet is a ready file
  from console/docs/hosts/*.md; both halves link back to their sources.
*/
export function Connect() {
  return (
    <section id="connect" className="scroll-mt-24 band-panel rhythm-short" aria-labelledby="connect-title">
      <Container>
        <SectionHeading id="connect-title" eyebrow={CONNECT_HEAD.eyebrow} title={CONNECT_HEAD.title} sub={CONNECT_HEAD.sub} />

        <div className="col-span-12 mt-10 grid gap-x-10 gap-y-12 border-t border-line pt-10 lg:grid-cols-2">
          <ConnectHosts />
          <div className="min-w-0">
            <ConnectGateway />
            <ConnectDocker />
          </div>
        </div>
      </Container>
    </section>
  )
}
