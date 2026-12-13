import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { NOT_FOUND } from '../content'

/*
  The page nobody plans to see. It says what happened, keeps the two buttons of
  the offer, and names three sections of the page so a reader who mistyped a
  URL still lands somewhere useful.
*/
const SECTION_LINKS = [
  { href: '/#tools', label: 'the tool catalogue' },
  { href: '/#install', label: 'the install steps' },
  { href: '/#faq', label: 'the questions' },
]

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
        <p className="col-span-12 mt-8 t-body-sm text-muted">
          Looking for something on the page?{' '}
          {SECTION_LINKS.map((s, i) => (
            <span key={s.href}>
              {i > 0 && (i === SECTION_LINKS.length - 1 ? ' and ' : ', ')}
              <a href={s.href} className="text-brand-text underline decoration-line-strong underline-offset-4 hover:text-fg">
                {s.label}
              </a>
            </span>
          ))}{' '}
          are one click away.
        </p>
      </Container>
    </section>
  )
}
