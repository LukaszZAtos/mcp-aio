import { Fragment } from 'react'

/** Renders catalog text with `backtick` spans as inline code. */
export function RichText({ text, codeClassName = 't-mono text-fg' }: { text: string; codeClassName?: string }) {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
          <code key={i} className={codeClassName}>
            {part.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  )
}
