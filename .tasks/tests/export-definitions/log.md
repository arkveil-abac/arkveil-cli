## 2026-11-29T21:09:00Z agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
new: TODO

## 2026-11-29T21:09:22Z agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
note
Owner on 2026-11-29: it need not be a single command, but the CLI has to learn to export tests. The request came out of the landing review, where 'exportable' is promised for tests.

## 2026-11-29T23:54:46Z agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
claim: TODO → IN_PROGRESS

## 2026-11-30T00:03:07Z agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
handoff arkveil-bot: IN_PROGRESS → PAUSED
Built and unit-tested; typecheck, lint, 249 tests and build pass. Not verified live: every stored credential is rejected, so the tree check and the round trip wait for 'arkveil login'. Docs are not updated for the same reason. Nothing is committed; the changes are in the working tree on main.

## 2026-11-30T01:44:02Z arkveil-bot via agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
claim: PAUSED → IN_PROGRESS

## 2026-11-30T01:44:26Z arkveil-bot via agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
pause: IN_PROGRESS → PAUSED
Live verification done by the agent session after the owner wrote "Выполнил arkveil login": the tests tree returns full definitions for all 14 tests, and the round trip passed for the three specification types; the temporary copies are deleted. User docs updated in arkveil-landing. Nothing is committed. Waiting for the owner's review.

## 2026-11-30T01:51:56Z agent s:C175DAFD-DA35-4EDE-A6AF-0E396D509DD9
commit 567edce on tests-export: tests get, tests export and tests create --from, with the task tree; pull request #6 against main, opened as arkveil-bot on the owner's instruction.
