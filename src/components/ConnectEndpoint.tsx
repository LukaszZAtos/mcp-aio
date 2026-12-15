export function ConnectEndpoint() {
  return (
    <dl className="mt-4 grid gap-2 border-t border-line pt-4">
      <div className="min-w-0">
        <dt className="t-mono text-[12px] text-faint">Endpoint</dt>
        <dd className="mt-1 t-mono text-[13px] leading-[1.45] break-all text-brand-text">https://mcp.zielu.uk/mcp?profile=gateway</dd>
      </div>
      <div className="min-w-0">
        <dt className="t-mono text-[12px] text-faint">Auth header</dt>
        <dd className="mt-1 t-mono text-[13px] leading-[1.45] break-words text-brand-text">{'Authorization: Bearer <aenv_token>'}</dd>
      </div>
    </dl>
  )
}
