import { ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { DOCS } from '../content'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  The page nobody plans to see. It says what happened, keeps the two buttons of
  the offer, and names three sections of the page so a reader who mistyped a
  URL still lands somewhere useful.
*/
export function NotFound() {
  const lazy = useLazyCopy()
  if (!lazy) return <section className="band-page rhythm-tall" aria-busy="true" />
  const n = lazy.notFound
  return (
    <section className="band-page rhythm-tall">
      <Container className="text-center">
        <p className="t-mono col-span-12 inline-flex items-center justify-center gap-3 text-brand-text">
          <span aria-hidden className="h-px w-6 bg-brand" />
          {n.eyebrow}
        </p>
        <h1 className="t-display col-span-12 mx-auto mt-6 max-w-[12ch] text-fg">{n.title}</h1>
        <p className="t-body col-span-12 mx-auto mt-6 max-w-[46ch] text-muted">{n.sub}</p>
        <p className="t-mono col-span-12 mt-6 text-muted">
          <span className="text-warn">✕</span> {n.expectedLabel} <span className="text-brand-text">{n.pageToken}</span>, {n.gotLabel}{' '}
          <span className="text-warn">{n.undefinedToken}</span>
        </p>
        <div className="col-span-12 mt-10 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/">{n.primaryLabel}</ButtonLink>
          <ButtonLink href={DOCS} variant="dark" target="_blank" rel="noreferrer">
            {n.secondaryLabel}
          </ButtonLink>
        </div>
        <p className="col-span-12 mt-8 t-body-sm text-muted">
          {n.lookingPrefix}
          {n.links.map((s, i) => (
            <span key={s.href}>
              {i > 0 && (i === n.links.length - 1 ? n.conjunction : n.separator)}
              <a href={s.href} className="text-brand-text underline decoration-line-strong underline-offset-4 hover:text-fg">
                {s.label}
              </a>
            </span>
          ))}{' '}
          {n.suffix}
        </p>
      </Container>
    </section>
  )
}
