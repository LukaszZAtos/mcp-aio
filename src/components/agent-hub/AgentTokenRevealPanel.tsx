import { Check, Copy, KeyRound } from 'lucide-react'
import { useState } from 'react'

export interface MintedAgentTokenPayload {
  agentName: string
  agentSlug: string
  token: string
  prefix: string
  mcpEndpointUrl: string
  rotated?: boolean
}

interface AgentTokenRevealPanelProps {
  mintedToken: MintedAgentTokenPayload
  onDismiss: () => void
  onCopyError: (msg: string) => void
}

type SnippetTab = 'raw' | 'cursor' | 'claude' | 'vscode' | 'curl'

export function AgentTokenRevealPanel({
  mintedToken,
  onDismiss,
  onCopyError,
}: AgentTokenRevealPanelProps) {
  const [tab, setTab] = useState<SnippetTab>('raw')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const serverKey = `mcp-aio-${mintedToken.agentSlug}`

  const cursorSnippet = JSON.stringify(
    {
      mcpServers: {
        [serverKey]: {
          url: mintedToken.mcpEndpointUrl,
          headers: {
            Authorization: `Bearer ${mintedToken.token}`,
          },
        },
      },
    },
    null,
    2,
  )

  const vscodeSnippet = JSON.stringify(
    {
      servers: {
        [serverKey]: {
          type: 'http',
          url: mintedToken.mcpEndpointUrl,
          headers: {
            Authorization: `Bearer ${mintedToken.token}`,
          },
        },
      },
    },
    null,
    2,
  )

  const claudeCliSnippet = `claude mcp add --transport http ${serverKey} "${mintedToken.mcpEndpointUrl}" --header "Authorization: Bearer ${mintedToken.token}"`

  const curlSnippet = `curl -X POST "${mintedToken.mcpEndpointUrl}" \\
  -H "Authorization: Bearer ${mintedToken.token}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
    } catch {
      onCopyError('Nie udało się skopiować do schowka.')
    }
  }

  const activeSnippet =
    tab === 'cursor'
      ? cursorSnippet
      : tab === 'claude'
        ? claudeCliSnippet
        : tab === 'vscode'
          ? vscodeSnippet
          : curlSnippet

  const tabItems: Array<{ id: SnippetTab; label: string }> = [
    { id: 'raw', label: 'Token i URL' },
    { id: 'cursor', label: 'Cursor (mcp.json)' },
    { id: 'claude', label: 'Claude Code CLI' },
    { id: 'vscode', label: 'VS Code (mcp.json)' },
    { id: 'curl', label: 'Test cURL' },
  ]

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
          <KeyRound className="h-4 w-4 shrink-0" />
          <span>
            {mintedToken.rotated
              ? `Zrotowano klucz MCP (poprzedni unieważniony) dla agenta: ${mintedToken.agentName}`
              : `Jednorazowy odczyt nowego tokenu MCP dla agenta: ${mintedToken.agentName}`}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-medium text-amber-900 dark:text-amber-200 hover:underline whitespace-nowrap shrink-0"
        >
          Ukryj klucz
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-amber-500/25 pb-2">
        {tabItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              tab === item.id
                ? 'bg-zinc-900 text-white dark:bg-amber-200 dark:text-zinc-950'
                : 'text-amber-900/80 dark:text-amber-200/80 hover:bg-amber-500/15'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'raw' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950 px-3 py-2 font-mono text-xs text-emerald-300">
            <span className="truncate">{mintedToken.token}</span>
            <button
              type="button"
              onClick={() => void copyValue('token', mintedToken.token)}
              className="shrink-0 inline-flex items-center gap-1 rounded bg-zinc-800 px-2.5 py-1 text-[11px] text-white hover:bg-zinc-700 whitespace-nowrap"
            >
              {copiedKey === 'token' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedKey === 'token' ? 'Skopiowano' : 'Kopiuj token'}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950 px-3 py-2 font-mono text-xs text-sky-300">
            <span className="truncate">{mintedToken.mcpEndpointUrl}</span>
            <button
              type="button"
              onClick={() => void copyValue('url', mintedToken.mcpEndpointUrl)}
              className="shrink-0 inline-flex items-center gap-1 rounded bg-zinc-800 px-2.5 py-1 text-[11px] text-white hover:bg-zinc-700 whitespace-nowrap"
            >
              {copiedKey === 'url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedKey === 'url' ? 'Skopiowano' : 'Kopiuj URL MCP'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-amber-900/85 dark:text-amber-200/85">
              Gotowa konfiguracja klienta MCP z przypisanym profilem i sesją tego agenta:
            </span>
            <button
              type="button"
              onClick={() => void copyValue(`snippet-${tab}`, activeSnippet)}
              className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
            >
              {copiedKey === `snippet-${tab}` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedKey === `snippet-${tab}` ? 'Skopiowano' : 'Kopiuj konfigurację'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11px] text-emerald-200">
            {activeSnippet}
          </pre>
        </div>
      )}
    </div>
  )
}
