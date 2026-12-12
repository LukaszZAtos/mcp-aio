import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { NOT_FOUND } from '../content'

export function NotFound() {
  return (
    <Container className="py-28 text-center">
      <p className="inline-flex items-center gap-2 text-[14px] font-medium text-brand-text">
        <span aria-hidden className="h-px w-6 bg-brand/70" />
        {NOT_FOUND.eyebrow}
      </p>
      <h1 className="mt-3 text-[40px] leading-[1.08] font-normal tracking-[-0.025em] text-fg sm:text-[56px]">{NOT_FOUND.title}</h1>
      <p className="mx-auto mt-4 max-w-[460px] text-[17px] leading-relaxed text-muted">{NOT_FOUND.sub}</p>
      <p className="mt-6 font-mono text-[13.5px] text-muted">
        <span className="text-danger">✕</span> expected <span className="text-brand-text">a page</span>, got <span className="text-danger">undefined</span>
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink href={NOT_FOUND.primary.href}>{NOT_FOUND.primary.label}</ButtonLink>
        <ButtonLink href={NOT_FOUND.secondary.href} variant="dark" target="_blank" rel="noreferrer">
          {NOT_FOUND.secondary.label}
        </ButtonLink>
      </div>
    </Container>
  )
}
