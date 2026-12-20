/**
 * R116 (L5): operator CLI for one-time paid-call consent.
 *
 *   --paid-consent list [--tool <name>] [--all]
 *   --paid-consent grant --tool <name> --amount <n> --currency <CUR>
 *             --params <fingerprint> --caller <id> [--ttl 10m] [--by operator]
 *
 * The caller identity is hashed before it reaches the consent file.
 */
import type { Config } from '../config.js'
import { parseConsentDuration } from '../store/consents.js'
import { PaidConsentStore } from './consents.js'

function readFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag)
  if (idx >= 0 && args[idx + 1] && !args[idx + 1]!.startsWith('--')) return args[idx + 1]
  const prefix = `${flag}=`
  const inline = args.find((arg) => arg.startsWith(prefix))
  return inline ? inline.slice(prefix.length) : undefined
}

export async function runPaidConsentCommand(args: string[], config: Config): Promise<number> {
  const rawSub = readFlagValue(args, '--paid-consent') ?? 'list'
  const sub = rawSub.trim().toLowerCase()
  if (sub === 'pending' || sub === 'reconcile') {
    const { PaidReceiptStore } = await import('./guard.js')
    const receipts = new PaidReceiptStore(config.paidReceiptsFile)
    if (sub === 'pending') {
      process.stdout.write(JSON.stringify({ reservations: await receipts.pendingReservations() }) + '\n')
      return 0
    }
    const id = readFlagValue(args, '--reservation')
    const outcome = readFlagValue(args, '--outcome')
    if (!id || !args.includes('--confirmed-stopped') || (outcome !== 'charged' && outcome !== 'not-charged')) {
      process.stderr.write('Verify the provider outcome and stopped worker, then pass --reservation <id> --outcome charged|not-charged --confirmed-stopped.\n')
      return 1
    }
    const record = await receipts.reconcile(id, outcome)
    process.stdout.write(JSON.stringify({ reservation: id, receipt: record.id, outcome }) + '\n')
    return 0
  }
  const store = new PaidConsentStore(config.paidConsentsFile)
  await store.init()

  if (sub === 'list') {
    const tool = readFlagValue(args, '--tool')
    const listed = await store.list({ tool, includeInactive: args.includes('--all') })
    process.stdout.write(
      `${JSON.stringify(
        {
          consents: listed.consents,
          skippedLines: listed.skippedLines,
          file: listed.file,
          switch: config.paidToolsEnabled ? 'enabled' : 'disabled',
        },
        null,
        2,
      )}\n`,
    )
    return 0
  }

  if (sub === 'grant') {
    const tool = readFlagValue(args, '--tool')
    const amountRaw = readFlagValue(args, '--amount')
    const currency = readFlagValue(args, '--currency')
    const params = readFlagValue(args, '--params')
    const caller = readFlagValue(args, '--caller')
    const ttlRaw = readFlagValue(args, '--ttl')
    const ttlMs = ttlRaw ? parseConsentDuration(ttlRaw) : config.paidConsentTtlMs
    if (!tool || !amountRaw || !currency || !params || !caller) {
      process.stderr.write(
        'Pass --tool <name> --amount <n> --currency <CUR> --params <fingerprint> --caller <caller-id>. Use --paid-consent list to read active consents.\n',
      )
      return 1
    }
    const amount = Number(amountRaw)
    if (!Number.isFinite(amount) || amount <= 0) {
      process.stderr.write('--amount must be a positive number.\n')
      return 1
    }
    if (ttlMs === null || ttlMs === undefined) {
      process.stderr.write(`Cannot read --ttl "${ttlRaw}". Use 30s, 10m, 2h or 1d.\n`)
      return 1
    }
    try {
      const record = await store.grant({
        tool,
        amount,
        currency,
        paramsHash: params,
        caller,
        grantedBy: readFlagValue(args, '--by') ?? 'operator',
        ttlMs,
        note: readFlagValue(args, '--note') ?? null,
      })
      process.stdout.write(`${JSON.stringify({ granted: record, oneTime: true }, null, 2)}\n`)
      return 0
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
      return 1
    }
  }

  process.stderr.write(`Unknown --paid-consent command "${rawSub}". Use list, grant, pending or reconcile.\n`)
  return 1
}
