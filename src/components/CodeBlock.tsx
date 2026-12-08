import { useState } from 'react'

import { Button } from './Button'

/** A framed block of commands with a copy key. */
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
      <pre tabIndex={0} aria-label="Code" className="focus-ring m-0 whitespace-pre-wrap break-words px-4 pb-10 pt-3 font-mono text-lead leading-[1.15] sm:pb-3 sm:pr-24">
        {lines.join('\n')}
      </pre>
      <div className="absolute bottom-1.5 right-1.5 sm:bottom-auto sm:top-1.5">
        <Button size="sm" variant="ghost" onClick={copy} aria-live="polite">
          {state === 'copied' ? 'COPIED' : state === 'failed' ? 'NO CLIPBOARD' : 'COPY'}
        </Button>
      </div>
    </div>
  )
}
