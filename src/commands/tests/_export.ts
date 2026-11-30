/**
 * Test definitions as documents to keep: what `tests get` and `tests export`
 * print, and what `tests create --from` reads back.
 *
 * The API has no GET for a single test, so the tests navigation tree is the
 * source: every TEST node carries its `TestDTO` in `resource`, specification
 * included. The specification is passed through as returned, never rebuilt
 * field by field, so a specification kind this CLI does not know yet still
 * survives the round trip.
 */
import { CliError, ExitCode, UsageError } from "../../lib/errors.js";
import type { TreeNode } from "../_resolve.js";
import type { ResolvedNavigationTree, TestDTO, TestStatus } from "../../lib/types.js";

/**
 * One test as a document. The first five fields are what a test is and exactly
 * what `tests create` needs; `id`, `nodeId` and `folderPath` are there for the
 * reader's orientation, and `--from` ignores them.
 */
export interface TestExport {
  name: string;
  description?: string;
  tags: string[];
  status: TestStatus;
  /** As the API returned it — `{ "type": …, … }`. */
  specification: Record<string, unknown>;
  /** The test's resource id (what `tests history` takes). */
  id?: string;
  /** The test's navigation node id (what `tests update` / `delete` take). */
  nodeId?: string;
  /** Folder titles from the tree root down to the test; informational only. */
  folderPath?: string[];
}

/** A test node found in the tree, with the folders above it. */
export interface TestEntry {
  nodeId: string;
  resource: TestDTO;
  folderPath: string[];
}

/**
 * Every test of the tree, once each (a DAG can reach a node twice), in tree
 * order. A TEST node without `resource` means the kernel did not hand the
 * definition back — that is reported, never skipped, since an export that
 * silently drops tests is worse than none.
 */
export function collectTests(tree: ResolvedNavigationTree): TestEntry[] {
  const entries: TestEntry[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];

  const visit = (node: TreeNode, path: string[]): void => {
    if (node.resourceType === "TEST" && node.type !== "FOLDER") {
      const id = node.id ?? "";
      if (!seen.has(id)) {
        seen.add(id);
        const resource = node.resource as TestDTO | undefined;
        if (resource?.specification === undefined) {
          missing.push(`${node.title ?? "(untitled)"} (${id})`);
        } else {
          entries.push({ nodeId: id, resource, folderPath: path });
        }
      }
    }
    const below = node.root || node.type !== "FOLDER" ? path : [...path, node.title ?? ""];
    const children = Array.isArray(node.children) ? (node.children as TreeNode[]) : [];
    for (const child of children) visit(child, below);
  };
  visit(tree.root as TreeNode, []);

  if (missing.length > 0) {
    throw new CliError(
      `The tests tree came back without the definition of ${missing.length} test(s): ${missing.join(", ")}.`,
      {
        hint: "The Arkveil API must return each test's resource in GET /api/v1/navigation/trees/tests. This needs a fix on the API side, not a CLI retry.",
      },
    );
  }
  return entries;
}

/** The export document for one test. */
export function toExportDocument(entry: TestEntry): TestExport {
  const r = entry.resource;
  return {
    name: r.name,
    ...(r.description !== undefined && r.description !== null ? { description: r.description } : {}),
    tags: r.tags ?? [],
    status: r.status,
    specification: r.specification as unknown as Record<string, unknown>,
    id: r.id,
    nodeId: entry.nodeId,
    folderPath: entry.folderPath,
  };
}

/**
 * Find one test by resource id, node id or name. An exact name wins over a
 * case-insensitive one; more than one match is a usage error listing them,
 * none is a not-found (exit 4).
 */
export function findTest(entries: TestEntry[], ref: string): TestEntry {
  const byId = entries.filter((e) => e.resource.id === ref || e.nodeId === ref);
  const exact = entries.filter((e) => e.resource.name === ref);
  let matches = unique([...byId, ...exact]);
  if (matches.length === 0) {
    const wanted = ref.trim().toLowerCase();
    matches = entries.filter((e) => e.resource.name.trim().toLowerCase() === wanted);
  }

  if (matches.length === 1) return matches[0]!;
  if (matches.length === 0) {
    throw new CliError(`No test matches "${ref}".`, {
      exitCode: ExitCode.NotFound,
      hint: "Pass a test id, a node id or the exact name; `arkveil tests export` lists every test.",
    });
  }
  throw new UsageError(
    `"${ref}" matches ${matches.length} tests: ${matches
      .map((e) => `"${e.resource.name}" (id ${e.resource.id}, node ${e.nodeId})`)
      .join("; ")}.`,
    "Pass the test id or the node id instead.",
  );
}

function unique(entries: TestEntry[]): TestEntry[] {
  return [...new Map(entries.map((e) => [e.nodeId, e])).values()];
}

/** File-system-safe stem of a test name: lowercase, runs of other characters become "-". */
export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug.length > 0 ? slug : "test";
}

/**
 * One file name per document, `<slug>.json`. Names that slug to the same stem
 * get the first 8 characters of their test id appended, so a name never wins a
 * file by tree order and a re-export lands each test in the same file.
 */
export function fileNames(docs: TestExport[]): string[] {
  const stems = docs.map((d) => slugify(d.name));
  const counts = new Map<string, number>();
  for (const stem of stems) counts.set(stem, (counts.get(stem) ?? 0) + 1);

  const names = stems.map((stem, i) =>
    counts.get(stem)! > 1 ? `${stem}-${(docs[i]!.id ?? String(i + 1)).slice(0, 8)}` : stem,
  );
  // An 8-character id prefix colliding too, or a suffixed name meeting a plain
  // one, falls back to the whole id — still deterministic.
  const taken = new Map<string, number>();
  for (const name of names) taken.set(name, (taken.get(name) ?? 0) + 1);
  return names.map((name, i) => {
    const full = taken.get(name)! > 1 ? `${stems[i]}-${docs[i]!.id ?? String(i + 1)}` : name;
    return `${full}.json`;
  });
}
