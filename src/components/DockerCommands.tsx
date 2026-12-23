import { DOCKER_COMMANDS } from '../connect-tools'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { CopyButton } from './CopyButton'

export function DockerCommands() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return null
  const labels = lazy.connect.docker.commandLabels as Record<string, string>
  return (
    <>
      {DOCKER_COMMANDS.map((cmd) => {
        const label = labels[cmd.id] ?? cmd.id
        return (
          <div key={cmd.id} className="mt-4">
            <p className="t-mono text-[13px] leading-[1.45] break-words text-faint">{label}</p>
            <div className="relative mt-1.5 min-w-0">
              <pre
                tabIndex={0}
                role="region"
                aria-label={lazy.connect.docker.commandAria(label)}
                className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 pt-3 pb-11 t-mono leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
              >
                {cmd.code}
              </pre>
              <CopyButton text={cmd.code} label={t.ui.copy} className="absolute right-1.5 bottom-1.5" />
            </div>
          </div>
        )
      })}
    </>
  )
}
