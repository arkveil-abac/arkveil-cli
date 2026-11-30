## Done
- `arkveil tests get <test>`, `arkveil tests export [--out <dir>]` and `arkveil tests create --from <json|@file|->`, as in design.md. Built by an Opus subagent on 2026-11-29; the main session read the diff, re-ran the checks and did the live verification after the owner logged in.
- New files: `src/commands/tests/_export.ts`, `_from.ts`, `export.ts`, `get.ts`, and `tests/tests-export.test.ts` (37 cases).
- Changed files: `src/commands/tests/index.ts`, `create.ts`, `_body.ts` (one export), `README.md`.
- User docs: the `tests` section of arkveil-landing `content/docs/cli/commands.mdx` now lists the three commands and describes the export document. That change is uncommitted in the arkveil-landing working tree.

## Verified
- `pnpm typecheck`: exit 0. `pnpm lint`: exit 0. `pnpm test`: 20 files, 249 tests passed. `pnpm build`: success.
- Live, on 2026-11-29 after the owner ran `arkveil login`, against the workspace of that login at https://api.arkveil.com:
  - The tests tree returns all 14 tests of the workspace with `resource` and the whole specification: 6 action access, 4 dataset read, 4 dataset write. Every dataset test and 2 of the action tests carry `scenario.datasetFixtures`.
  - `tests export` printed 14 documents. `tests export --out <dir>` wrote 14 files named after the tests. `tests get` works by id and by exact name, with human and `--json` output.
  - Round trip for one test of each type ("Owner can view their own invoice", "User sees only their own invoices", "Finance edits only draft invoices"): exported with `tests get --json`, created again with `tests create --parent <folder> --from @file --name zz-export-roundtrip-<ts>-<type>`, exported again and compared. Each copy was equal to its original apart from id, nodeId and name, fixtures included.
  - The three temporary copies were deleted; afterwards `tests export` returned the same 14 tests and no `zz-export-roundtrip-` name.
- Not exercised live: a name collision under `--out` and the rejection of specification-building flags next to `--from`. Both are covered by unit tests; the second was also tried by hand by the subagent.

## Open
- Committed as 567edce on branch `tests-export` and opened as pull request #6 against `main` (https://github.com/arkveil-abac/arkveil-cli/pull/6), on the owner's instruction. Not merged, not released.
- The user docs change is still uncommitted in the arkveil-landing working tree (`content/docs/cli/commands.mdx`). It describes commands that are not in a released CLI yet, so it should be published together with the release that carries them.
- `arkveil skill` text is served by the platform, not by this repository. It describes the authoring workflow and names only that workflow's commands, so it has no command list to extend; whether it should mention export is the owner's call.

## Next
- Review and merge of pull request #6 by the owner, then a CLI release.
- Publish the user docs with that release.
