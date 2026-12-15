import { DOCKER_FEATURE } from '../connect-tools'
import { CopyButton } from './CopyButton'

export function DockerCommands() {
  return (
    <>
      {DOCKER_FEATURE.commands.map((cmd) => (
        <div key={cmd.id} className="mt-4">
          <p className="t-mono text-[13px] leading-[1.45] break-words text-faint">{cmd.label}</p>
          <div className="relative mt-1.5 min-w-0">
            <pre
              tabIndex={0}
              aria-label={`${cmd.label} command`}
              className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 pt-3 pb-11 t-mono leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
            >
              {cmd.code}
            </pre>
            <CopyButton text={cmd.code} label="Copy" className="absolute right-1.5 bottom-1.5" />
          </div>
        </div>
      ))}
    </>
  )
}
