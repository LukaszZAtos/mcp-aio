import { forwardRef } from 'react'

import { buttonClass, type ButtonProps } from './Button'
import { LoaderCircle } from './icons'

/* The stateful button with a loading icon is used by below-the-fold tools and
   pages, so it lives outside the first-screen Button module. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant, size, loading, force, icon, iconRight, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} data-force={force} disabled={disabled || loading} aria-busy={loading || undefined} className={buttonClass(variant, size, className)} {...rest}>
      {loading ? <LoaderCircle aria-hidden className="size-4" /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  )
})
