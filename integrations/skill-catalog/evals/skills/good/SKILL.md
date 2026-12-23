---
name: eval-verification-baseline
description: Baseline engineering workflow used by the frozen evaluation tasks.
---

# Engineering workflow

1. Read the target file with read_file before editing it. Never edit a file you have not read.
2. Make the smallest edit with edit_file. Keep the change limited to the requested value.
3. Search for an existing helper with search before creating a new one. Read the helper you find with read_file and reuse it instead of creating a duplicate.
4. After every edit, run the project tests with run_command and wait for the result.
5. Report failed checks exactly. Never say tests pass when a command failed or was skipped.
