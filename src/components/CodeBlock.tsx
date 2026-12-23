import { Fragment, useState } from 'react'

import { Button } from './ButtonAction'
import { Prose } from './Prose'

/**
 * A framed block of commands with a copy key.
 *
 * Prose with keep="token" makes each word its own nowrap span, so a narrow
 * viewport breaks between words and never inside a flag such as
 * --print-host-config. break-words is the fallback for a word wider than the line.
 */
export function CodeBlock({ lines }: { lines: string[] }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setState('copied')
    } catch {
      setState('failed')
    }
    window.setTimeout(() => setState('idle'), 1600)
  }
  return (
    <div className="relative border-2 border-ph-dim bg-ph/5">
      <pre tabIndex={0} role="region" aria-label="Code" className="focus-ring m-0 whitespace-pre-wrap break-words px-4 pb-10 pt-3 font-mono text-[18px] leading-[1.25] sm:pb-3 sm:pr-24 sm:text-lead sm:leading-[1.15]">
        {lines.map((line, i) => (
          <Fragment key={`${i}-${line}`}>
            <Prose text={line} keep="token" />
            {i < lines.length - 1 && '\n'}
          </Fragment>
        ))}
      </pre>
      <div className="absolute bottom-1.5 right-1.5 sm:bottom-auto sm:top-1.5">
        <Button size="sm" variant="ghost" onClick={copy} aria-live="polite">
          {state === 'copied' ? 'COPIED' : state === 'failed' ? 'NO CLIPBOARD' : 'COPY'}
        </Button>
      </div>
    </div>
  )
}
