/*
  Shared validation for the control12 measurement report. The site generator
  and the console test suite both use it, so a missing field, a wrong type, an
  out-of-range metric or a value that disagrees with the committed reports fails
  the gate instead of reaching the page.
*/
const CONTROL12_FILE = 'scripts/agent-ux-control12-queries.json'
const SHA256 = /^[0-9a-f]{64}$/

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const isUnitNumber = (value) => isFiniteNumber(value) && value >= 0 && value <= 1
const isNonNegativeInteger = (value) => Number.isInteger(value) && value >= 0
const round3 = (value) => Number(Number(value).toFixed(3))
const round4 = (value) => Number(Number(value).toFixed(4))

export function validateQualityMetrics(label, metrics, problems = []) {
  if (!isObject(metrics)) {
    problems.push(`${label}: metrics is not an object`)
    return problems
  }
  for (const key of ['top1', 'top3', 'mrr']) {
    if (!isFiniteNumber(metrics[key])) problems.push(`${label}: ${key} is not a finite number`)
    else if (!isUnitNumber(metrics[key])) problems.push(`${label}: ${key} ${metrics[key]} is out of range 0..1`)
  }
  if (!isNonNegativeInteger(metrics.noToolTotal)) problems.push(`${label}: noToolTotal is not a non-negative integer`)
  if (!isNonNegativeInteger(metrics.noToolCorrect)) problems.push(`${label}: noToolCorrect is not a non-negative integer`)
  if (
    isNonNegativeInteger(metrics.noToolTotal) &&
    isNonNegativeInteger(metrics.noToolCorrect) &&
    metrics.noToolCorrect > metrics.noToolTotal
  ) {
    problems.push(`${label}: noToolCorrect ${metrics.noToolCorrect} exceeds noToolTotal ${metrics.noToolTotal}`)
  }
  if (metrics.total !== undefined) {
    if (!Number.isInteger(metrics.total) || metrics.total <= 0) problems.push(`${label}: total is not a positive integer`)
    else if (isFiniteNumber(metrics.top1) && isUnitNumber(metrics.top1)) {
      const hits = Math.round(metrics.top1 * metrics.total)
      if (round3(hits / metrics.total) !== round3(metrics.top1)) {
        problems.push(`${label}: top1 ${metrics.top1} does not match ${hits}/${metrics.total}`)
      }
    }
  }
  return problems
}

export function validateControl12Report(report, options = {}) {
  const problems = []
  if (!isObject(report)) return ['control12.json: report is not an object']
  if (typeof report.generatedAt !== 'string' || Number.isNaN(Date.parse(report.generatedAt))) {
    problems.push(`control12.json: generatedAt ${String(report.generatedAt)} is not an ISO date`)
  }

  const checkRun = (label, run) => {
    if (!isObject(run)) {
      problems.push(`${label}: report section is not an object`)
      return
    }
    if (run.id !== 'control12') problems.push(`${label}: id ${String(run.id)} is not control12`)
    if (run.role !== 'measurement') problems.push(`${label}: role ${String(run.role)} is not measurement`)
    if (run.file !== CONTROL12_FILE) problems.push(`${label}: file ${String(run.file)} is not ${CONTROL12_FILE}`)
    if (typeof run.sha256 !== 'string' || !SHA256.test(run.sha256)) {
      problems.push(`${label}: sha256 is not a 64-character hex hash`)
    } else if (options.sha256 && run.sha256 !== options.sha256) {
      problems.push(`${label}: sha256 does not match the query file`)
    }
    validateQualityMetrics(label, run.metrics, problems)
    if (!isObject(run.metrics)) return
    if (options.queryCount !== undefined && run.metrics.total !== options.queryCount) {
      problems.push(`${label}: total ${String(run.metrics.total)} != query count ${options.queryCount}`)
    }
    if (options.noToolTotal !== undefined && run.metrics.noToolTotal !== options.noToolTotal) {
      problems.push(`${label}: noToolTotal ${String(run.metrics.noToolTotal)} != ${options.noToolTotal} query requests`)
    }
    if (options.noToolCorrect !== undefined && run.metrics.noToolCorrect !== options.noToolCorrect) {
      problems.push(`${label}: noToolCorrect ${String(run.metrics.noToolCorrect)} != ${options.noToolCorrect}`)
    }
    if (Array.isArray(run.queriesList) && Number.isInteger(run.metrics.total) && run.queriesList.length !== run.metrics.total) {
      problems.push(`${label}: queriesList length ${run.queriesList.length} != total ${run.metrics.total}`)
    }
  }

  checkRun('firstRun', report.firstRun)
  checkRun('control12-after-fix', report['control12-after-fix'])

  if (options.docsFirst && isObject(report.firstRun?.metrics)) {
    const metrics = report.firstRun.metrics
    for (const key of ['top1', 'top3', 'mrr']) {
      if (isFiniteNumber(metrics[key]) && round3(metrics[key]) !== options.docsFirst[key]) {
        problems.push(`firstRun: ${key} ${round3(metrics[key])} != docs ${options.docsFirst[key]}`)
      }
    }
    for (const key of ['noToolCorrect', 'noToolTotal']) {
      if (options.docsFirst[key] !== null && options.docsFirst[key] !== undefined && metrics[key] !== options.docsFirst[key]) {
        problems.push(`firstRun: ${key} ${String(metrics[key])} != docs ${options.docsFirst[key]}`)
      }
    }
  }

  if (options.expectedAfterFix && isObject(report['control12-after-fix']?.metrics)) {
    const metrics = report['control12-after-fix'].metrics
    for (const key of ['top1', 'top3', 'mrr']) {
      if (isFiniteNumber(metrics[key]) && round3(metrics[key]) !== options.expectedAfterFix[key]) {
        problems.push(`control12-after-fix: ${key} ${round3(metrics[key])} != control.json ${options.expectedAfterFix[key]}`)
      }
    }
    for (const key of ['noToolCorrect', 'noToolTotal']) {
      if (metrics[key] !== options.expectedAfterFix[key]) {
        problems.push(
          `control12-after-fix: ${key} ${String(metrics[key])} != control.json ${options.expectedAfterFix[key]}`,
        )
      }
    }
  }

  if (!isObject(report.combined)) {
    problems.push('control12.json: combined is not an object')
  } else {
    const combined = report.combined
    if (!Number.isInteger(combined.queries) || combined.queries <= 0) {
      problems.push(`combined: queries ${String(combined.queries)} is not a positive integer`)
    }
    for (const key of ['top1', 'top3', 'mrr']) {
      if (!isUnitNumber(combined[key])) problems.push(`combined: ${key} ${String(combined[key])} is out of range 0..1`)
    }
    for (const key of ['noToolCorrect', 'noToolTotal', 'misses']) {
      if (!isNonNegativeInteger(combined[key])) problems.push(`combined: ${key} is not a non-negative integer`)
    }
    if (
      isNonNegativeInteger(combined.noToolTotal) &&
      isNonNegativeInteger(combined.noToolCorrect) &&
      combined.noToolCorrect > combined.noToolTotal
    ) {
      problems.push('combined: noToolCorrect exceeds noToolTotal')
    }
    if (options.combinedExpected) {
      const expected = options.combinedExpected
      if (combined.queries !== expected.queries) {
        problems.push(`combined: queries ${combined.queries} != control.json ${expected.queries}`)
      }
      for (const key of ['top1', 'top3', 'mrr']) {
        if (isFiniteNumber(combined[key]) && isFiniteNumber(expected[key]) && round4(combined[key]) !== round4(expected[key])) {
          problems.push(`combined: ${key} ${round4(combined[key])} != control.json ${round4(expected[key])}`)
        }
      }
      for (const key of ['noToolCorrect', 'noToolTotal', 'misses']) {
        if (combined[key] !== expected[key]) {
          problems.push(`combined: ${key} ${String(combined[key])} != control.json ${expected[key]}`)
        }
      }
    }
  }

  return problems
}
