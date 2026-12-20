import { statfs } from 'node:fs/promises'
import { writeLog } from '../../agent-env-mcp-server/src/lib/structured-log.js'

type Capacity = { blocks: number; bavail: number; bsize: number }
type Status = 'ok' | 'low' | 'critical' | 'unknown'
type Snapshot = { status: Status; availableBytes: number | null; totalBytes: number | null }

export function storagePressure(
  home: string,
  read: (path: string) => Promise<Capacity> = path => statfs(path),
  log = writeLog,
) {
  let previous: Status | undefined
  let pending: Promise<Snapshot> | undefined

  async function measure(): Promise<Snapshot> {
    let result: Snapshot = { status: 'unknown', availableBytes: null, totalBytes: null }
    try {
      // bavail excludes blocks reserved for privileged processes.
      const { blocks, bavail, bsize } = await read(home)
      const totalBytes = blocks * bsize
      const availableBytes = bavail * bsize
      if (blocks > 0 && bsize > 0 && bavail >= 0 && bavail <= blocks &&
          Number.isSafeInteger(totalBytes) && Number.isSafeInteger(availableBytes)) {
        const ratio = bavail / blocks
        const status = ratio <= 0.01 ? 'critical' : ratio <= 0.05 ? 'low' : 'ok'
        result = { status, availableBytes, totalBytes }
      }
    } catch {
      // A failed measurement must not expose the path or mark the disk healthy.
    }
    const { status } = result
    if (status !== previous && (previous !== undefined || status !== 'ok')) {
      log({
        level: status === 'critical' ? 'error' : status === 'ok' ? 'info' : 'warning',
        msg: 'storage_pressure', status,
      })
    }
    previous = status
    return result
  }

  return () => (pending ??= measure().finally(() => { pending = undefined }))
}
