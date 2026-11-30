import { Option, type Command } from "commander";
import { run } from "../../lib/run.js";
import { collect } from "../_collect.js";
import { createTest, type CreateTestOptions } from "./create.js";
import { getTest } from "./get.js";
import { exportTests } from "./export.js";
import { updateTest } from "./update.js";
import type { TestBodyOptions } from "./_body.js";
import { setTestStatus } from "./set-status.js";
import { deleteTest } from "./delete.js";
import { runTest } from "./run.js";
import { runAllTests } from "./run-all.js";
import { testHistory } from "./history.js";
import { runInfo } from "./run-info.js";
import type { TestStatus } from "../../lib/types.js";

const STATUSES = ["GENERATED", "DRAFT", "ENABLED", "DISABLED"];
const SPECIFICATION_TYPES = ["ACTION_ACCESS", "DATASET_READ", "DATASET_WRITE"];
const SELECTOR_TYPES = ["ACTION_SET", "FORMULA", "ALL_ACTIONS"];
const EXPECTED_ACCESS = ["GRANTED", "DENIED"];
const WRITE_OPERATIONS = ["CREATE", "UPDATE", "DELETE"];

const SPEC_HELP = `
A test body is root metadata plus one polymorphic specification. --type picks
which one; the flags for the other kinds are rejected rather than ignored.

  ACTION_ACCESS (default)
    --selector-type ACTION_SET|FORMULA|ALL_ACTIONS  (default ALL_ACTIONS)
    --action-code (repeatable, ACTION_SET)   --formula <dsl> (FORMULA)
    --user / --context / --request           --expected-access GRANTED|DENIED
    --must-be-granted-by <policyId> (repeatable)

  DATASET_READ / DATASET_WRITE
    --dataset-code <datasource.schema.table>
    --fixtures <json>    rows for the tested dataset: a row array, or a
                         { "<dataset code>": [rows] } map. Omitted means [] —
                         an empty table, which is a legitimate fixture. Row
                         values must match the dataset's dataSchema column
                         types — "id": 1 for an INTEGER pk, not "id": "1"
                         (the --expected-* flags, by contrast, always take
                         pks as strings).
    --user / --context   (no --request: data policies cannot read request.*)

  DATASET_READ
    --expected-pk <pk>   primary key expected visible (repeatable); must name
                         a fixture row. Values are canonicalized locally
                         (UUIDs lowercased, LONG normalized) to match what
                         the server stores.

  DATASET_WRITE
    --operation CREATE|UPDATE|DELETE   the mutation under test (required)
    --expected-writable-pk <pk>    TOUCH check — fixture rows the mutation may
                                   take (UPDATE/DELETE; repeatable)
    --expected-producible-pk <pk>  RESULT check — fixture rows admitted as
                                   post-states (CREATE/UPDATE; repeatable)
    DELETE asserts writable only, CREATE producible only, UPDATE either or
    both. For the RESULT check the fixture rows play candidate post-states.
    Pks are canonicalized like --expected-pk.

  --spec <json> passes a whole specification object through instead, for
  anything the flags do not cover. It is the same shape the API echoes back in
  resource.specification.

Names are unique per workspace and there is no upsert: creating a duplicate is
a plain 400. Read the tree first, then create or update by node id.

Examples:
  $ arkveil tests create --parent <folderId> --name "Admins delete articles" \\
      --status ENABLED --selector-type ACTION_SET --action-code articles:delete \\
      --user '{"role":"admin"}' --expected-access GRANTED

  $ arkveil tests create --parent <folderId> --name "Region scoping" \\
      --status ENABLED --type DATASET_READ \\
      --dataset-code demo_billing.public.payment \\
      --user '{"region":"EU"}' \\
      --fixtures '[{"id":"pay-1","region":"EU"},{"id":"pay-2","region":"US"}]' \\
      --expected-pk pay-1

  $ arkveil tests create --parent <folderId> --name "Only own drafts deletable" \\
      --status ENABLED --type DATASET_WRITE --operation DELETE \\
      --dataset-code demo_billing.public.invoice \\
      --user '{"id":"u-42"}' \\
      --fixtures '[{"id":"inv-1","owner_id":"u-42","status":"draft"},{"id":"inv-2","owner_id":"u-7","status":"draft"}]' \\
      --expected-writable-pk inv-1
`;

const DOCUMENT_HELP = `
An export document is what a test is — name, description, tags, status and the
whole specification (fixtures and expected outcome included), as the API
returns it — plus id, nodeId and folderPath for orientation. The definitions
are read from the tests navigation tree.
`;

const GET_HELP = `${DOCUMENT_HELP}
<test> is the test's resource id, its node id or its exact name (a
case-insensitive name match is the fallback). More than one match is an error
listing the candidates; none exits 4. --json prints the export document.

Examples:
  $ arkveil tests get "Admins delete articles"
  $ arkveil tests get <testId> --json > admins-delete.json
`;

const EXPORT_HELP = `${DOCUMENT_HELP}
Without --out, stdout is one JSON array of export documents, with or without
--json. With --out, each test is written to <dir>/<name>.json (the name
lowercased, other characters turned into "-"); names that collide get the
first 8 characters of the test id appended. Existing files are overwritten;
files of tests that no longer exist are left alone.

Examples:
  $ arkveil tests export > tests.json
  $ arkveil tests export --out ./arkveil-tests
  $ for f in ./arkveil-tests/*.json; do
      arkveil tests create --parent <folderId> --from "@$f"
    done
`;

const FROM_HELP = `
--from <json|@file|-> creates the test from one export document (\`tests get
--json\`, or one element or file of \`tests export\`). Its specification is sent
as exported. --name, --description, --tag (replaces the whole list), --status
and --spec override the document's fields; the specification-building flags
(--type, --user, --fixtures, …) are rejected with --from. id, nodeId and
folderPath are ignored: --parent decides the folder.

  $ arkveil tests create --parent <folderId> --from @admins-delete.json \\
      --name "Admins delete articles (copy)"
`;

const RUN_ID_HELP = `
Accepts the test's node id (as shown in \`model all\` / \`model tests\`) or its
resource id: the node endpoint is tried first and the resource endpoint is the
fallback. An id that names a node of another kind — a folder, an action — is
reported as such rather than retried.
`;

const EXIT_CODE_HELP = `
Exit codes (so this works as a CI gate):
  0  every run PASSED
  8  at least one run FAILED — an assertion did not hold
  9  at least one run ERRORed — the test could not run at all (missing action,
     deleted dataset, fixture that no longer matches the schema)
`;

/**
 * Attach the flags shared by `create` and `update`. On `create`, `--from` can
 * supply name and status, so there they are checked by the command instead of
 * being mandatory to commander.
 */
function withTestBodyOptions(command: Command, isCreate: boolean): Command {
  if (isCreate) {
    command
      .requiredOption("--parent <id>", "parent folder id")
      .option("--from <json>", "an exported test document: inline JSON, @file, or -")
      .option("--name <name>", "test name (required unless --from gives it)")
      .addOption(new Option("--status <status>", "test status (required unless --from gives it)").choices(STATUSES));
  } else {
    command
      .requiredOption("--name <name>", "test name")
      .addOption(new Option("--status <status>", "test status").choices(STATUSES).makeOptionMandatory());
  }
  return command
    .option("--description <text>", "description")
    .option("--tag <tag>", "tag (repeatable)", collect, [])
    .addOption(
      new Option("--type <type>", "specification type")
        .choices(SPECIFICATION_TYPES)
        .default("ACTION_ACCESS"),
    )
    .option("--spec <json>", "whole specification: inline JSON, @file, or -")
    .addOption(new Option("--selector-type <type>", "action selector type").choices(SELECTOR_TYPES))
    .option("--action-code <code>", "action code (ACTION_SET selector; repeatable)", collect, [])
    .option("--formula <dsl>", "formula DSL (FORMULA selector)")
    .option("--user <json>", "user attributes as JSON object", "{}")
    .option("--context <json>", "context attributes as JSON object", "{}")
    .option("--request <json>", "request attributes as JSON object (ACTION_ACCESS only)")
    .addOption(new Option("--expected-access <access>", "expected access outcome").choices(EXPECTED_ACCESS))
    .option("--must-be-granted-by <policyId>", "required granting policy id (repeatable)", collect, [])
    .option("--dataset-code <code>", "canonical dataset code (dataset tests)")
    .option("--fixtures <json>", "fixture rows for the tested dataset (dataset tests)")
    .option("--expected-pk <pk>", "expected visible primary key (DATASET_READ; repeatable)", collect, [])
    .addOption(
      new Option("--operation <operation>", "mutation under test (DATASET_WRITE)").choices(
        WRITE_OPERATIONS,
      ),
    )
    .option(
      "--expected-writable-pk <pk>",
      "pk expected writable — TOUCH check (DATASET_WRITE UPDATE/DELETE; repeatable)",
      collect,
    )
    .option(
      "--expected-producible-pk <pk>",
      "pk expected producible — RESULT check (DATASET_WRITE CREATE/UPDATE; repeatable)",
      collect,
    )
    .addHelpText("after", SPEC_HELP);
}

export function registerTests(program: Command): void {
  const tests = program.command("tests").description("Create, run, and inspect access tests");

  withTestBodyOptions(tests.command("create").description("Create a test"), true)
    .addHelpText("after", FROM_HELP)
    .action(async (options: CreateTestOptions, command: Command) => {
      const explicit = (key: string): boolean => {
        const source = command.getOptionValueSource(key);
        return source !== undefined && source !== "default";
      };
      await run(command, (ctx) => createTest(ctx, options, explicit));
    });

  withTestBodyOptions(tests.command("update <testNodeId>").description("Update a test"), false).action(
    async (testNodeId: string, options: TestBodyOptions, command: Command) => {
      await run(command, (ctx) => updateTest(ctx, testNodeId, options));
    },
  );

  tests
    .command("get <test>")
    .description("Show one test's full definition (by test id, node id or exact name)")
    .addHelpText("after", GET_HELP)
    .action(async (ref: string, _options: unknown, command: Command) => {
      await run(command, (ctx) => getTest(ctx, ref));
    });

  tests
    .command("export")
    .description("Export every test's full definition, as a JSON array or one file per test")
    .option("--out <dir>", "write one <name>.json file per test into this directory")
    .addHelpText("after", EXPORT_HELP)
    .action(async (options: { out?: string }, command: Command) => {
      await run(command, (ctx) => exportTests(ctx, options));
    });

  tests
    .command("set-status <testNodeId>")
    .description("Change a test's status")
    .addOption(new Option("--status <status>", "new status").choices(STATUSES).makeOptionMandatory())
    .action(async (testNodeId: string, options: { status: TestStatus }, command: Command) => {
      await run(command, (ctx) => setTestStatus(ctx, testNodeId, options.status));
    });

  tests
    .command("delete <testNodeId>")
    .description("Delete a test")
    .option("-y, --yes", "skip the confirmation prompt")
    .action(async (testNodeId: string, options: { yes?: boolean }, command: Command) => {
      await run(command, (ctx) => deleteTest(ctx, testNodeId, options));
    });

  tests
    .command("run <testId>")
    .description("Run a single test (accepts the test's node id or its resource id)")
    .addHelpText("after", RUN_ID_HELP)
    .addHelpText("after", EXIT_CODE_HELP)
    .action(async (testId: string, _options: unknown, command: Command) => {
      await run(command, (ctx) => runTest(ctx, testId));
    });

  tests
    .command("run-all")
    .description("Run every ENABLED test (action and dataset tests alike)")
    .addHelpText("after", EXIT_CODE_HELP)
    .action(async (_options: unknown, command: Command) => {
      await run(command, (ctx) => runAllTests(ctx));
    });

  tests
    .command("history [testId]")
    .description("Show run history (per test, or aggregate when no id is given)")
    .addHelpText(
      "after",
      "\nUnlike `tests run`, this takes the test's resource id only — run history\n" +
        "keys on the resource, and a node id will not resolve here.\n",
    )
    .action(async (testId: string | undefined, _options: unknown, command: Command) => {
      await run(command, (ctx) => testHistory(ctx, testId));
    });

  tests
    .command("run-info <runId>")
    .description("Show a single run with per-action results")
    .action(async (runId: string, _options: unknown, command: Command) => {
      await run(command, (ctx) => runInfo(ctx, runId));
    });
}
