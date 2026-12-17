import { forwardRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { LoaderCircle } from './icons'

import { cx } from '../lib/cx'
import { Link } from '../lib/router'

export type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'
export type Force = 'hover' | 'focus' | 'pressed'

/*
  `primary` is the phosphor call to action, `dark` a raised button with a lit
  edge, `secondary` a flat raised button. Buttons speak in the mono face, 15 px.
  `data-force` pins a state for the style guide.
*/
const variants: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-on-brand hover:bg-brand-text data-[force=hover]:bg-brand-text active:bg-amber data-[force=pressed]:bg-amber',
  dark: 'bg-page text-fg ring-1 ring-inset ring-line-strong hover:bg-panel data-[force=hover]:bg-panel active:bg-page data-[force=pressed]:bg-page',
  secondary: 'bg-panel text-fg hover:bg-page data-[force=hover]:bg-page active:bg-page data-[force=pressed]:bg-page',
  ghost: 'text-muted hover:bg-page hover:text-fg data-[force=hover]:bg-page data-[force=hover]:text-fg active:bg-panel data-[force=pressed]:bg-panel',
  danger: 'bg-warn text-page hover:bg-amber data-[force=hover]:bg-amber active:bg-warn data-[force=pressed]:bg-warn',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 gap-1.5 px-3.5 t-mono rounded-control',
  md: 'h-11 gap-2 px-4 t-mono rounded-control',
  lg: 'h-13 gap-2.5 px-6 t-mono rounded-control',
}

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cx(
    'relative inline-flex max-w-full shrink-0 select-none items-center justify-center text-center whitespace-normal font-medium uppercase tracking-[0.06em] transition-[background-color,box-shadow,color,transform] active:scale-[0.98] data-[force=pressed]:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45',
    variants[variant],
    sizes[size],
    className,
  )
}

type Common = { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean; force?: Force; icon?: ReactNode; iconRight?: ReactNode }

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & Common

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant, size, loading, force, icon, iconRight, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} data-force={force} disabled={disabled || loading} aria-busy={loading || undefined} className={buttonClass(variant, size, className)} {...rest}>
      {loading ? <LoaderCircle aria-hidden className="size-4" /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  )
})

export function ButtonLink({ href, variant, size, force, icon, iconRight, className, children, ...rest }: Common & { href: string; className?: string; children: ReactNode; target?: string; rel?: string; 'aria-label'?: string; onClick?: () => void }) {
  return (
    <Link href={href} data-force={force} className={buttonClass(variant, size, className)} {...rest}>
      {icon}
      {children}
      {iconRight}
    </Link>
  )
}

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'sm' | 'md'; force?: Force }>(
  function IconButton({ label, size = 'md', className, children, force, ...rest }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        aria-label={label}
        title={label}
        data-force={force}
        className={cx(
          'inline-grid shrink-0 place-items-center rounded-control text-muted transition-colors hover:bg-page hover:text-fg data-[force=hover]:bg-page data-[force=hover]:text-fg active:bg-panel data-[force=pressed]:bg-panel disabled:opacity-40 disabled:pointer-events-none',
          size === 'sm' ? 'size-10 sm:size-8' : 'size-10',
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    )
  },
)
