// R215: preload for the startup/memory gate only.
// On SIGUSR2 it runs GC (the child starts with --expose-gc) and writes one
// JSON report with RSS/heap numbers. Production startup does not load this.
'use strict'

const fs = require('node:fs')

// The parent always starts this preload with --expose-gc, so global.gc exists.
const reportPath = process.env.AGENT_ENV_GC_REPORT_PATH
if (reportPath && process.platform !== 'win32') {
  let count = 0
  process.on('SIGUSR2', () => {
    if (typeof global.gc === 'function') {
      global.gc()
      global.gc()
    }
    const memory = process.memoryUsage()
    count += 1
    fs.writeFileSync(
      reportPath,
      JSON.stringify({
        count,
        rssBytes: memory.rss,
        heapUsedBytes: memory.heapUsed,
        heapTotalBytes: memory.heapTotal,
        externalBytes: memory.external,
        arrayBuffersBytes: memory.arrayBuffers,
        at: Date.now(),
      }),
    )
  })
}
