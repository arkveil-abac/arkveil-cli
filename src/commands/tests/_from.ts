/**
 * `tests create --from`: a test body from one export document, with explicit
 * flags overriding the document's fields.
 *
 * The document's `specification` is sent as it came — never rebuilt — so a kind
 * the CLI does not know yet still goes back in. Only enough is checked to fail
 * with a field-level message instead of a bare 400.
 */
import { readJsonInput } from "../../lib/input.js";
import { UsageError } from "../../lib/errors.js";
import { parseSpecFlag, type TestBodyOptions } from "./_body.js";
import type { CliContext } from "../../lib/context.js";
import type { TestBody, TestSpecification, TestStatus } from "../../lib/types.js";

const STATUSES: readonly string[] = ["GENERATED", "DRAFT", "ENABLED", "DISABLED"];

/** Export fields that orient a reader and are dropped on the way back in. */
const INFORMATIONAL = new Set(["id", "nodeId", "folderPath", "createdAt", "updatedAt"]);
const BODY_FIELDS = new Set(["name", "description", "tags", "status", "specification"]);

/**
 * Flags that build a specification piece by piece. With `--from` the document's
 * specification is whole, so they are rejected rather than merged into it;
 * `--spec` replaces it outright.
 */
const SHAPE_FLAGS: [keyof TestBodyOptions, string][] = [
  ["type", "--type"],
  ["selectorType", "--selector-type"],
  ["actionCode", "--action-code"],
  ["formula", "--formula"],
  ["user", "--user"],
  ["context", "--context"],
  ["request", "--request"],
  ["expectedAccess", "--expected-access"],
  ["mustBeGrantedBy", "--must-be-granted-by"],
  ["datasetCode", "--dataset-code"],
  ["fixtures", "--fixtures"],
  ["expectedPk", "--expected-pk"],
  ["operation", "--operation"],
  ["expectedWritablePk", "--expected-writable-pk"],
  ["expectedProduciblePk", "--expected-producible-pk"],
];

/**
 * Build the body from `--from`. `explicit` says whether the user set a flag on
 * the command line (as opposed to its default), which is what decides an
 * override: `--name`, `--description`, `--tag`, `--status` and `--spec` replace
 * the document's field, and `--tag` replaces the whole tag list.
 */
export async function buildBodyFromDocument(
  ctx: CliContext,
  options: TestBodyOptions & { from: string },
  explicit: (key: keyof TestBodyOptions) => boolean,
): Promise<TestBody> {
  const shape = SHAPE_FLAGS.filter(([key]) => explicit(key)).map(([, flag]) => flag);
  if (shape.length > 0) {
    throw new UsageError(
      `${shape.join(", ")} ${shape.length === 1 ? "does" : "do"} not combine with --from.`,
      "--from carries the whole specification; replace it with --spec, or edit the document.",
    );
  }

  const doc = parseDocument(await readJsonInput(options.from, "--from"));
  for (const key of Object.keys(doc)) {
    if (!BODY_FIELDS.has(key) && !INFORMATIONAL.has(key)) {
      ctx.out.warn(`--from: ignoring unknown field "${key}".`);
    }
  }

  const name = explicit("name") ? options.name : readName(doc);
  const status = explicit("status") ? options.status : readStatus(doc);
  const tags = explicit("tag") ? (options.tag ?? []) : readTags(doc);
  const description = explicit("description") ? options.description : readDescription(doc);
  const specification =
    options.spec !== undefined
      ? parseSpecFlag(await readJsonInput(options.spec, "--spec"))
      : readSpecification(doc);

  return {
    name,
    ...(description !== undefined ? { description } : {}),
    tags,
    status,
    specification,
  };
}

function parseDocument(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) {
    throw new UsageError(
      `--from takes one test document, not an array (got ${value.length} element(s)).`,
      "Pick one, e.g. `jq '.[0]'`, or export with `--out <dir>` for one file per test.",
    );
  }
  if (value === null || typeof value !== "object") {
    throw new UsageError("--from must be a JSON object: one document from `arkveil tests export` or `tests get --json`.");
  }
  return value as Record<string, unknown>;
}

function readName(doc: Record<string, unknown>): string {
  const name = doc["name"];
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new UsageError('--from needs a non-empty "name" (or pass --name).');
  }
  return name;
}

function readStatus(doc: Record<string, unknown>): TestStatus {
  const status = doc["status"];
  if (typeof status !== "string" || !STATUSES.includes(status)) {
    throw new UsageError(
      `--from needs a "status" of ${STATUSES.join(", ")} (got ${JSON.stringify(status)}).`,
      "Or pass --status.",
    );
  }
  return status as TestStatus;
}

function readTags(doc: Record<string, unknown>): string[] {
  const tags = doc["tags"];
  if (tags === undefined || tags === null) return [];
  if (!Array.isArray(tags) || !tags.every((t) => typeof t === "string")) {
    throw new UsageError('--from: "tags" must be an array of strings.');
  }
  return tags as string[];
}

function readDescription(doc: Record<string, unknown>): string | undefined {
  const description = doc["description"];
  if (description === undefined || description === null) return undefined;
  if (typeof description !== "string") throw new UsageError('--from: "description" must be a string.');
  return description;
}

/** Checked for shape only: an object with a string `type`. Its kind is the server's call. */
function readSpecification(doc: Record<string, unknown>): TestSpecification {
  const spec = doc["specification"];
  if (spec === null || typeof spec !== "object" || Array.isArray(spec)) {
    throw new UsageError('--from needs a "specification" object (or pass --spec).');
  }
  if (typeof (spec as Record<string, unknown>)["type"] !== "string") {
    throw new UsageError('--from: "specification" needs a string "type".');
  }
  return spec as TestSpecification;
}
