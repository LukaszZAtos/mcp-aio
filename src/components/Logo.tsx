import { useI18n } from '../i18n'
import { cx } from '../lib/cx'
import { Link } from '../lib/router'

/** The mark: a chevron prompt and a cursor block. Replace with your own logo. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cx('size-7', className)}>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="var(--color-raised)" stroke="var(--color-line-strong)" />
      <path d="M12.5 10.5 7.5 16l5 5.5" fill="none" stroke="var(--color-brand)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="16" y="18.5" width="9" height="3.4" rx="1.2" fill="var(--color-brand)" />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  const { t } = useI18n()
  return (
    <Link
      href="/"
      className={cx('t-body font-display font-semibold tracking-[-0.02em] inline-flex min-h-10 items-center gap-2.5 rounded-lg text-fg', className)}
      aria-label={t.ui.homeLabel}
    >
      <LogoMark />
      <span className="hidden min-[360px]:inline">{t.brand.name}</span>
    </Link>
  )
}
