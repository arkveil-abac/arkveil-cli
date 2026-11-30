# Design: exporting test definitions

Decided on 2026-11-29 by the session that started the implementation. The owner left the command
shape open and then allowed that session to decide ("можешь принимать решения по реализации сам").
He had said earlier that one command for the whole model is not required.

## Commands

- `arkveil tests get <test>` — one test. `<test>` is a test id, a node id or an exact name. Human
  output is a short summary followed by the specification; `--json` prints the export document.
- `arkveil tests export [--out <dir>]` — every test of the workspace. Without `--out` the export
  documents go to stdout as one JSON array. With `--out` each test becomes a file in that
  directory, named after the test, with collisions resolved deterministically.
- `arkveil tests create --from <json|@file|->` — the way back in: takes one export document and
  creates the test from it. `--parent` works as today, and explicit flags override the fields of
  the document.

## The export document

```json
{
  "name": "…",
  "description": "…",
  "tags": ["…"],
  "status": "ENABLED",
  "specification": { "type": "…", "…": "…" }
}
```

These five fields are what a test is, and they are exactly what `tests create` needs. An export may
also carry `id`, `nodeId` and the folder path for the reader's orientation; `--from` ignores them.
`specification` is passed through as the API returned it, never rebuilt field by field, so a
specification type the CLI does not know yet still survives a round trip.

## Where the data comes from

The tests navigation tree, `GET /api/v1/navigation/trees/tests`: per the generated schema each test
node carries `resource` as `TestDTO`, with the whole specification. The API has no GET for a single
test, so `tests get` reads the tree too.

This rests on the kernel really filling `resource` for every test node, fixtures included. It has
to be checked against a live workspace first. If it does not hold, the CLI cannot export tests
without a kernel change: stop and report instead of working around it.

## Not in scope

- Policies, targets and the rest of the model. This task is about tests.
- Importing a directory in one command. `tests create --from` takes one document; a shell loop
  covers a directory.
- Preserving folder placement on import. The folder path is exported for information only.
