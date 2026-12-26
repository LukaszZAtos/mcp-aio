import { createHash } from 'node:crypto'

// Walk the source once per rule. Counting matches must not depend on the
// number of locations we choose to display in a human-readable report.
export function lineNumbers(text: string, re: RegExp): number[] {
  const pattern = new RegExp(re.source, re.global ? re.flags : re.flags + 'g')
  const lines: number[] = []
  let line = 1
  let newline = text.indexOf('\n')
  for (const match of text.matchAll(pattern)) {
    while (newline !== -1 && newline < match.index) {
      line++
      newline = text.indexOf('\n', newline + 1)
    }
    lines.push(line)
  }
  return lines
}

// A moved finding is unchanged. Review edits to the matching lines without
// copying their contents into the committed report.
export function evidenceId(source: readonly string[], lines: readonly number[]): string {
  const evidence = lines.map(n => source[n - 1]!.trim())
  return createHash('sha256').update(JSON.stringify(evidence)).digest('hex').slice(0, 16)
}
