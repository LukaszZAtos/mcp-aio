# R488: class and escape overlap in the repeated-atom regex guard

## Problem

After the repeated-atom guard was added, `regexAtomsOverlap` recognised only
equal atoms, `.` and pairs of bracket classes. Adjacent quantified atoms that
overlap through classes or escapes, for example `\w*[a-z]*\w*[a-z]*b` or
`(a)*(?:a)*b`, still passed `unsafeRegexPatternReason`.

## Fix

- `regex-safety.ts`: each single-character atom is tested against a small set
  of representative ASCII probes, so classes, escapes, literals and `.` only
  overlap when they can match a shared character. Quantified groups and
  uncompilable atoms stay conservatively overlapping.
- `multi-workspace.test.ts`: new refused patterns and allowed safe patterns
  (`\s*\w+`, `mcp-[0-9]+`, `foo.*bar.*baz`).

## Verification

```
cd console
npx tsx tests/multi-workspace.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
```

All pass: `PASS multi-workspace tests`, `TSC=0`, `SCAN=0`. Direct check:
the three new unsafe patterns return the overlap error, the three safe
patterns return `null`.
