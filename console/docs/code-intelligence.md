# Symbol trace and code impact hints (R472)

`symbol_trace` and `code_impact` are read-only static source hints in the
`files` group (capability category `code-intelligence`). They read TypeScript,
JavaScript and Python text only. They never write workspace files, never run a
build or test command and never import project code. The only write they can
cause is the normal read-only tool artifact spill for very large output.

## `symbol_trace`

Given a symbol name and an optional workspace path or subdirectory, it returns
every definition and reference it can see across that scope:

- `kind`: `definition`, `reference`, `import` or `export`;
- `file`, `line`, `column`, `language`, `symbolKind` and a short trimmed source
  line in `text`;
- `confidence`: `high`, `medium` or `low`, with `lowConfidence: true` on low
  confidence hits (for example a bare property key name);
- `maxResults` (1-200, default 100) and a clear `partial` flag with counts before
  the cap; a capped or scan-truncated result says so in `message` and `warnings`.

It honours the same workspace/sandbox bounds, `resolveInsideReal` symlink rules
and ignore list (`node_modules`, `.git`, `dist`, `dist-server`, `coverage`,
`__pycache__`, `.venv`, `venv`, `build`) as the other code scanners. Files
larger than 512 KiB are skipped with a warning and mark the result partial; the
total scan is bounded at 16 MiB. Every result carries `coverage.reads` and
`coverage.cannotSee` plus a `note`.

## `code_impact`

Inputs:

- `symbol`: a symbol name (all definitions of that name are targets);
- `file`: a source file path, with optional `changedLines` (for example `[12, 13]`);
- neither: the current working-tree changes (unstaged and staged Git diffs,
  merged) select changed symbols; changed lines that enclose no definition
  become a file-level target;
- `maxResults` (1-200, default 50).

If `file` is given without `changedLines`, the tool reads the working-tree
diff for that file. A clean working tree therefore gives an honest empty result;
pass `changedLines` to analyze a planned edit.

Each `hit` names a dependent file and gives:

- `rank`, `score`, `confidence` and `lowConfidence`;
- `reason`: `direct_import`, `re_export`, `call_site` or `type_only_use`, with
  a plain `reasonText`;
- `targetFiles`, `targetSymbols`, `dependentSymbols` and `exportedSymbols`
  (the exported symbols in the dependent file that most likely depend on the
  target);
- `evidence`: up to four `{ file, line, text }` source lines.

### Deterministic ranking model

The model is part of every result as `rankingModel`:

| Reason | Weight | Meaning |
| --- | --- | --- |
| `re_export` | 55 | `export ... from` re-exports the target symbol or file |
| `direct_import` | 50 | resolved relative/workspace import of the target |
| `call_site` | 40 | call or runtime use of the target name without a resolved import |
| `type_only_use` | 30 | type-only import or type position |

`score = reasonWeight * confidenceMultiplier`, rounded to two decimals, where
`high = 1`, `medium = 0.7` and `low = 0.4`. Ties break by reason order
(`re_export`, `direct_import`, `call_site`, `type_only_use`), then file path
codepoint order, target file/symbol, and first evidence line. No time, random
value or filesystem iteration order enters the score, so the same input gives
the same order.

A call or type name found without a resolved import is marked
`lowConfidence: true` and scores lower. Results are capped by `maxResults`; the
report also spills to the artifact store above 18,000 characters (keeping a
bounded inline preview) and says so in `message`, with `artifactId` and
`truncated: true`.

## What it covers and what it cannot see

Covered: definitions, imports, exports and references in TypeScript, JavaScript
and Python; relative and workspace-root imports (including `require` forms and
Python `from ... import`); re-exports of the target symbol or module; call sites
by name; type-only imports and type positions; exported enclosing symbols.

Not seen (stated in `coverage.cannotSee` and `note`): dynamic imports and
`require` with computed paths, string-built module paths, tsconfig path aliases
and package export maps, type inference and runtime values, monkey-patching,
generated code, and files skipped by size, ignore or symlink rules. Files from
other languages are reported as unsupported and never guessed.

Every result is a **hint**, not certainty: verify before editing, renaming or
deleting code. Outputs are marked as untrusted data because they echo source
names and source lines. Evidence and counts are deterministic for a given
workspace snapshot.

## Example

```json
{
  "symbol": "greet",
  "mode": "symbol",
  "hits": [
    {
      "rank": 1,
      "file": "src/barrel.ts",
      "reason": "re_export",
      "confidence": "high",
      "lowConfidence": false,
      "score": 55
    }
  ],
  "partial": false,
  "rankingModel": { "version": "r472-impact-v1" }
}
```
