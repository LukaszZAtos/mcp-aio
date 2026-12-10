/**
 * Inline text that keeps a run of characters on one line.
 *
 * A space is the only place where a line may break. keep="hyphen", the default,
 * wraps each hyphenated run so a narrow viewport does not split a flag or a name
 * (--print-config, agent-env-mcp-server). keep="token" wraps every run, which is
 * what a command needs: no word inside it may break.
 */
export function Prose({ text, keep = 'hyphen' }: { text: string; keep?: 'hyphen' | 'token' }) {
  const wrap = keep === 'token' ? /\S/ : /-/
  return (
    <>
      {text.split(/(\s+)/).map((part, i) =>
        wrap.test(part) ? (
          <span key={i} className="whitespace-nowrap">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  )
}
