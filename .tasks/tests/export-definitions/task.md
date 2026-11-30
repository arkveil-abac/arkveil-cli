---
status: PAUSED
priority: normal
depends_on: []
finishes_after: []
assignee: arkveil-bot
claimed_by: null
claimed_at: null
claimed_session: null
created: "2026-11-29T21:09:00Z"
updated: "2026-11-30T01:44:26Z"
---

# Export test definitions from the CLI

## Description

The CLI can create, change, delete and run tests, but it has no command that hands a test's
definition back. The public landing says "Every policy, target and test is exportable", and the exit
path depends on it: a team that leaves takes its tests along as the specification of the behavior to
preserve. Teach the CLI to export tests with their full definitions.

It does not have to be one command for the whole model. What matters is that every test can be
exported and that what comes out can go back in.

Facts confirmed in this repository on 2026-11-29 (main, b0711a3), none of them against a live
workspace:

- `src/commands/tests/index.ts` registers `create`, `update`, `set-status`, `delete`, `run`,
  `run-all`, `history` and `run-info`. Nothing reads a test.
- The API has no GET for a single test: `/api/v1/navigation/tests/{testNodeId}` offers PUT and
  DELETE only (`src/lib/generated/schema.d.ts`).
- The tests tree is the one place the definition comes back today. In the generated schema a node
  of `/api/v1/navigation/trees/tests` carries `resource`, and for a test that is `TestDTO` with
  `name`, `description`, `tags`, `status` and the whole `specification`. `arkveil model tests
  --json` prints that tree as returned (`src/commands/model/show.ts`). Whether the kernel fills
  `resource` for every test node, fixtures included, still has to be checked live.
- The way back in exists: `tests create --spec <json|@file|->` takes a whole specification, "the
  same shape the API echoes back in resource.specification" (help text in
  `src/commands/tests/index.ts`).

So the gap is narrower than "nothing can be exported": the data probably already reaches the CLI
inside a navigation tree, but no command presents a test as something to keep, and nobody has
checked that the round trip holds.

The shape of the command is open: one test, many tests, files or stdout. Decide it with the owner
before building.

## Acceptance criteria

- [x] Every test of a workspace can be exported through the CLI with its full definition: name,
      description, tags, status and the specification with its fixtures and expected outcome.
- [x] An exported test can be created again from what was exported, in the same or another
      workspace, and the re-created test is equal to the original apart from ids and timestamps.
- [x] The round trip is verified live for the three specification types — action access, dataset
      read and dataset write — not only against the generated schema.
- [x] Machine-readable output is available, and the command follows the CLI's conventions for
      `--json` and exit codes.
- [x] The command is documented in the user docs (arkveil-landing, `content/docs/cli/commands.mdx`),
      and `arkveil skill` names it where an agent would look for it, if the skill text lists
      commands.

## Notes

- 2026-11-29, agent: Owner on 2026-11-29: it need not be a single command, but the CLI has to learn to export tests. The request came out of the landing review, where 'exportable' is promised for tests.
