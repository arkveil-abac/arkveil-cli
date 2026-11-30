import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CliContext } from "../../lib/context.js";
import { unwrap } from "../../lib/api-client.js";
import { CliError } from "../../lib/errors.js";
import { collectTests, fileNames, toExportDocument, type TestEntry, type TestExport } from "./_export.js";
import type { ResolvedNavigationTree } from "../../lib/types.js";

/** Read every test from the tests navigation tree — the only read path for definitions. */
export async function fetchTests(ctx: CliContext): Promise<TestEntry[]> {
  const client = await ctx.getClient({ requireAuth: true });
  const spinner = ctx.out.spinner("Fetching tests…");
  let tree: ResolvedNavigationTree;
  try {
    tree = await unwrap(client.GET("/api/v1/navigation/trees/tests"), "GET");
    spinner.stop();
  } catch (err) {
    spinner.fail("Could not fetch the tests tree.");
    throw err;
  }
  return collectTests(tree);
}

/**
 * `tests export` — every test. Without `--out` the documents are the data and
 * go to stdout as one JSON array in either mode; with `--out` each becomes
 * `<dir>/<name>.json` and the data is the index of written files.
 */
export async function exportTests(ctx: CliContext, options: { out?: string }): Promise<void> {
  const docs = (await fetchTests(ctx)).map(toExportDocument);
  if (options.out === undefined) {
    ctx.out.json(docs);
    return;
  }

  const files = writeExport(options.out, docs);
  ctx.out.success(`Exported ${docs.length} test(s) to ${options.out}.`);
  const index = docs.map((d, i) => ({ id: d.id, nodeId: d.nodeId, name: d.name, file: files[i]! }));
  ctx.out.data(index, (o) =>
    index.length === 0
      ? o.c.dim("(no tests)")
      : o.table(
          ["NAME", "FILE"],
          index.map((e) => [e.name, e.file]),
        ),
  );
}

/** Write one pretty-printed file per document; returns the paths written. */
export function writeExport(dir: string, docs: TestExport[]): string[] {
  try {
    mkdirSync(dir, { recursive: true });
  } catch (err) {
    throw new CliError(`Cannot create the export directory ${dir}.`, {
      hint: "Check the path and its permissions.",
      cause: err,
    });
  }
  return fileNames(docs).map((name, i) => {
    const path = join(dir, name);
    try {
      writeFileSync(path, `${JSON.stringify(docs[i], null, 2)}\n`);
    } catch (err) {
      throw new CliError(`Cannot write ${path}.`, { hint: "Check the directory's permissions.", cause: err });
    }
    return path;
  });
}
