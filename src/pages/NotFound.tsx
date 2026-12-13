import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { NOT_FOUND } from '../content'

export function NotFound() {
  return (
    <section className="band-page rhythm-tall">
      <Container className="text-center">
        <p className="t-mono col-span-12 inline-flex items-center justify-center gap-3 text-brand-text">
          <span aria-hidden className="h-px w-6 bg-brand" />
          {NOT_FOUND.eyebrow}
        </p>
        <h1 className="t-display col-span-12 mx-auto mt-6 max-w-[12ch] text-fg">{NOT_FOUND.title}</h1>
        <p className="t-body col-span-12 mx-auto mt-6 max-w-[46ch] text-muted">{NOT_FOUND.sub}</p>
        <p className="t-mono col-span-12 mt-6 text-muted">
          <span className="text-warn">✕</span> expected <span className="text-brand-text">a page</span>, got <span className="text-warn">undefined</span>
        </p>
        <div className="col-span-12 mt-10 flex flex-wrap justify-center gap-3">
          <ButtonLink href={NOT_FOUND.primary.href}>{NOT_FOUND.primary.label}</ButtonLink>
          <ButtonLink href={NOT_FOUND.secondary.href} variant="dark" target="_blank" rel="noreferrer">
            {NOT_FOUND.secondary.label}
          </ButtonLink>
        </div>
      </Container>
    </section>
  )
}
