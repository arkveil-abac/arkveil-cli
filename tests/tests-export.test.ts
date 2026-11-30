import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  collectTests,
  fileNames,
  findTest,
  slugify,
  toExportDocument,
  type TestExport,
} from "../src/commands/tests/_export.js";
import { buildBodyFromDocument } from "../src/commands/tests/_from.js";
import { exportTests } from "../src/commands/tests/export.js";
import { getTest } from "../src/commands/tests/get.js";
import { createTest } from "../src/commands/tests/create.js";
import { CliError, UsageError } from "../src/lib/errors.js";
import { harness, type RecordedCall, type Reply } from "./_harness.js";
import type { CliContext } from "../src/lib/context.js";
import type { ResolvedNavigationTree } from "../src/lib/types.js";
import type { TestBodyOptions } from "../src/commands/tests/_body.js";

const TREE_PATH = "/api/v1/navigation/trees/tests";

const ACTION_SPEC = {
  type: "ACTION_ACCESS",
  selector: { type: "ACTION_SET", actionCodes: ["articles:delete"] },
  scenario: { userAttributes: { role: "admin" }, contextAttributes: {} },
  assertion: { expectedAccess: "GRANTED" },
};
const READ_SPEC = {
  type: "DATASET_READ",
  datasetCode: "demo.public.invoice",
  scenario: {
    userAttributes: { region: "EU" },
    contextAttributes: {},
    datasetFixtures: { "demo.public.invoice": [{ id: 1, region: "EU" }, { id: 2, region: "US" }] },
  },
  assertion: { expectedVisiblePks: ["1"] },
};
/** A kind this CLI does not know — it must survive export and --from untouched. */
const FUTURE_SPEC = { type: "SOMETHING_NEW", knob: { nested: [1, 2] } };

function testNode(id: string, resourceId: string, name: string, spec: unknown, extra: object = {}) {
  return {
    id,
    root: false,
    type: "RESOURCE",
    resourceType: "TEST",
    title: name,
    children: [],
    resource: {
      id: resourceId,
      name,
      tags: ["smoke"],
      status: "ENABLED",
      specification: spec,
      createdAt: "2026-11-29T10:00:00Z",
      updatedAt: "2026-11-29T10:00:00Z",
      ...extra,
    },
  };
}

function folder(id: string, title: string, children: unknown[]) {
  return { id, root: false, type: "FOLDER", title, children };
}

function tree(): ResolvedNavigationTree {
  const shared = testNode("n-3", "r-3", "Region scoping", READ_SPEC);
  return {
    dagType: "TESTS",
    root: {
      id: "root",
      root: true,
      type: "FOLDER",
      title: "Tests",
      children: [
        testNode("n-1", "r-1", "Admins delete articles", ACTION_SPEC, { description: "Admins may." }),
        folder("f-1", "Billing", [folder("f-2", "EU", [shared]), testNode("n-4", "r-4", "Future", FUTURE_SPEC)]),
        // The same node reached a second time through the DAG.
        folder("f-3", "Again", [shared]),
      ],
    },
  } as unknown as ResolvedNavigationTree;
}

function fakeContext(): { ctx: CliContext; warnings: string[] } {
  const warnings: string[] = [];
  const ctx = { out: { warn: (line: string) => warnings.push(line) } } as unknown as CliContext;
  return { ctx, warnings };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("collectTests — tree walk", () => {
  it("finds every test once, in tree order, with the folders above it", () => {
    const entries = collectTests(tree());
    expect(entries.map((e) => [e.nodeId, e.folderPath])).toEqual([
      ["n-1", []],
      ["n-3", ["Billing", "EU"]],
      ["n-4", ["Billing"]],
    ]);
  });

  it("reports a test node that came back without its resource instead of skipping it", () => {
    const t = tree();
    const children = (t.root.children as { resource?: unknown }[]);
    delete children[0]!.resource;
    expect(() => collectTests(t)).toThrow(/without the definition of 1 test\(s\): Admins delete articles \(n-1\)/);
  });

  it("returns nothing for an empty tree", () => {
    const empty = { dagType: "TESTS", root: { id: "root", root: true, type: "FOLDER", title: "Tests", children: [] } };
    expect(collectTests(empty as unknown as ResolvedNavigationTree)).toEqual([]);
  });
});

describe("toExportDocument", () => {
  it("is the five body fields plus orientation, with the specification passed through as is", () => {
    const [entry] = collectTests(tree());
    const doc = toExportDocument(entry!);
    expect(doc).toEqual({
      name: "Admins delete articles",
      description: "Admins may.",
      tags: ["smoke"],
      status: "ENABLED",
      specification: ACTION_SPEC,
      id: "r-1",
      nodeId: "n-1",
      folderPath: [],
    });
    expect(doc).not.toHaveProperty("createdAt");
    expect(doc.specification).toBe(entry!.resource.specification);
  });

  it("omits a description the test does not have, and keeps an unknown specification kind", () => {
    const docs = collectTests(tree()).map(toExportDocument);
    expect(docs[1]).not.toHaveProperty("description");
    expect(docs[2]!.specification).toEqual(FUTURE_SPEC);
  });
});

describe("findTest", () => {
  const entries = collectTests(tree());

  it.each([
    ["resource id", "r-3"],
    ["node id", "n-3"],
    ["exact name", "Region scoping"],
    ["name, case-insensitively", "  region SCOPING "],
  ])("finds a test by %s", (_label, ref) => {
    expect(findTest(entries, ref).nodeId).toBe("n-3");
  });

  it("prefers an exact name over a case-insensitive one", () => {
    const more = [...entries, ...collectTests(tree()).slice(1, 2).map((e) => ({
      ...e,
      nodeId: "n-9",
      resource: { ...e.resource, id: "r-9", name: "REGION SCOPING" },
    }))];
    expect(findTest(more, "REGION SCOPING").nodeId).toBe("n-9");
  });

  it("is a usage error listing the candidates when the ref matches more than one test", () => {
    const clash = entries.map((e) =>
      e.nodeId === "n-4" ? { ...e, resource: { ...e.resource, name: "r-1" } } : e,
    );
    const err = (() => {
      try {
        findTest(clash, "r-1");
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(UsageError);
    expect((err as Error).message).toMatch(/matches 2 tests/);
    expect((err as Error).message).toContain("node n-1");
    expect((err as Error).message).toContain("node n-4");
  });

  it("exits 4 when nothing matches", () => {
    expect(() => findTest(entries, "nope")).toThrow(CliError);
    try {
      findTest(entries, "nope");
    } catch (e) {
      expect((e as CliError).exitCode).toBe(4);
    }
  });
});

describe("file naming under --out", () => {
  const doc = (name: string, id: string): TestExport => ({
    name,
    tags: [],
    status: "ENABLED",
    specification: {},
    id,
  });

  it("slugs names to lowercase dash-separated stems", () => {
    expect(slugify("Admins delete articles")).toBe("admins-delete-articles");
    expect(slugify("  Région / EU: read?? ")).toBe("region-eu-read");
    expect(slugify("!!!")).toBe("test");
    expect(slugify("x".repeat(200))).toHaveLength(80);
  });

  it("gives unique names their plain stem", () => {
    expect(fileNames([doc("A b", "1111aaaa-x"), doc("C", "2222bbbb-y")])).toEqual(["a-b.json", "c.json"]);
  });

  it("suffixes every colliding name with its id prefix, independent of order", () => {
    const a = doc("Read EU", "aaaaaaaa-1111");
    const b = doc("read-eu", "bbbbbbbb-2222");
    expect(fileNames([a, b])).toEqual(["read-eu-aaaaaaaa.json", "read-eu-bbbbbbbb.json"]);
    expect(fileNames([b, a])).toEqual(["read-eu-bbbbbbbb.json", "read-eu-aaaaaaaa.json"]);
  });

  it("falls back to the whole id when a suffixed name still collides", () => {
    const a = doc("x", "abcdefgh-1");
    const b = doc("x", "abcdefgh-2");
    expect(fileNames([a, b])).toEqual(["x-abcdefgh-1.json", "x-abcdefgh-2.json"]);
  });
});

describe("tests export / get — commands", () => {
  const routes = (call: RecordedCall): Reply =>
    call.path === TREE_PATH ? { status: 200, body: tree() } : { status: 404 };

  it("prints every document as one JSON array on stdout, without --json too", async () => {
    const h = harness(routes);
    await exportTests(h.ctx, {});
    const docs = JSON.parse(h.stdout.join("")) as TestExport[];
    expect(docs.map((d) => d.name)).toEqual(["Admins delete articles", "Region scoping", "Future"]);
    expect(h.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`GET ${TREE_PATH}`]);
  });

  it("writes one file per test with --out and prints the index with --json", async () => {
    const dir = mkdtempSync(join(tmpdir(), "arkveil-export-"));
    try {
      writeFileSync(join(dir, "future.json"), "stale");
      const h = harness(routes, { json: true });
      await exportTests(h.ctx, { out: join(dir, "nested") });
      expect(readdirSync(join(dir, "nested")).sort()).toEqual([
        "admins-delete-articles.json",
        "future.json",
        "region-scoping.json",
      ]);
      const written = JSON.parse(readFileSync(join(dir, "nested", "region-scoping.json"), "utf8")) as TestExport;
      expect(written.specification).toEqual(READ_SPEC);
      expect(written.folderPath).toEqual(["Billing", "EU"]);
      const index = JSON.parse(h.stdout.join("")) as { name: string; file: string }[];
      expect(index.map((e) => e.file)).toEqual([
        join(dir, "nested", "admins-delete-articles.json"),
        join(dir, "nested", "region-scoping.json"),
        join(dir, "nested", "future.json"),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("get --json prints the export document of the matched test", async () => {
    const h = harness(routes, { json: true });
    await getTest(h.ctx, "n-3");
    const doc = JSON.parse(h.stdout.join("")) as TestExport;
    expect(doc).toMatchObject({ name: "Region scoping", id: "r-3", specification: READ_SPEC });
  });

  it("get renders a summary and the specification for humans", async () => {
    const h = harness(routes);
    await getTest(h.ctx, "Region scoping");
    const text = h.stdout.join("");
    expect(text).toContain("Billing / EU");
    expect(text).toContain("DATASET_READ");
    expect(text).toContain('"expectedVisiblePks"');
  });
});

describe("create --from", () => {
  const exported: TestExport = {
    name: "Region scoping",
    description: "EU sees EU",
    tags: ["smoke"],
    status: "ENABLED",
    specification: READ_SPEC,
    id: "r-3",
    nodeId: "n-3",
    folderPath: ["Billing", "EU"],
  };
  const none = (): boolean => false;
  const opts = (extra: Partial<TestBodyOptions & { from: string }> = {}) =>
    ({ from: JSON.stringify(exported), ...extra }) as TestBodyOptions & { from: string };

  it("builds the body from the document, dropping the orientation fields", async () => {
    const { ctx, warnings } = fakeContext();
    const body = await buildBodyFromDocument(ctx, opts(), none);
    expect(body).toEqual({
      name: "Region scoping",
      description: "EU sees EU",
      tags: ["smoke"],
      status: "ENABLED",
      specification: READ_SPEC,
    });
    expect(warnings).toEqual([]);
  });

  it("lets explicit flags override name, description, tags, status and the specification", async () => {
    const { ctx } = fakeContext();
    const set = new Set(["name", "description", "tag", "status"]);
    const body = await buildBodyFromDocument(
      ctx,
      opts({
        name: "copy",
        description: "other",
        tag: ["a", "b"],
        status: "DRAFT",
        spec: JSON.stringify(ACTION_SPEC),
      }),
      (key) => set.has(key),
    );
    expect(body).toEqual({
      name: "copy",
      description: "other",
      tags: ["a", "b"],
      status: "DRAFT",
      specification: ACTION_SPEC,
    });
  });

  it("does not take a flag's default value as an override", async () => {
    const { ctx } = fakeContext();
    const body = await buildBodyFromDocument(ctx, opts({ tag: [], user: "{}", type: "ACTION_ACCESS" }), none);
    expect(body.tags).toEqual(["smoke"]);
    expect(body.specification).toEqual(READ_SPEC);
  });

  it("rejects specification-building flags set alongside --from", async () => {
    const { ctx } = fakeContext();
    await expect(
      buildBodyFromDocument(ctx, opts({ user: '{"a":1}', fixtures: "[]" }), (k) => k === "user" || k === "fixtures"),
    ).rejects.toThrow("--user, --fixtures do not combine with --from.");
  });

  it("passes an unknown specification kind through untouched", async () => {
    const { ctx } = fakeContext();
    const body = await buildBodyFromDocument(
      ctx,
      { from: JSON.stringify({ ...exported, specification: FUTURE_SPEC }) } as TestBodyOptions & { from: string },
      none,
    );
    expect(body.specification).toEqual(FUTURE_SPEC);
  });

  it("warns about unknown fields and ignores the API's own ones", async () => {
    const { ctx, warnings } = fakeContext();
    await buildBodyFromDocument(
      ctx,
      opts({ from: JSON.stringify({ ...exported, createdAt: "x", extra: 1 }) }),
      none,
    );
    expect(warnings).toEqual(['--from: ignoring unknown field "extra".']);
  });

  it.each([
    ["an array", "[]", /not an array/],
    ["a scalar", "42", /must be a JSON object/],
    ["no name", JSON.stringify({ ...exported, name: "" }), /non-empty "name"/],
    ["a bad status", JSON.stringify({ ...exported, status: "ON" }), /"status" of GENERATED/],
    ["bad tags", JSON.stringify({ ...exported, tags: [1] }), /"tags" must be an array of strings/],
    ["no specification", JSON.stringify({ ...exported, specification: undefined }), /"specification" object/],
    ["a typeless specification", JSON.stringify({ ...exported, specification: {} }), /string "type"/],
    ["invalid JSON", "{", /--from is not valid JSON/],
  ])("rejects %s", async (_label, from, message) => {
    const { ctx } = fakeContext();
    const err = await buildBodyFromDocument(ctx, { from } as TestBodyOptions & { from: string }, none).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(UsageError);
    expect((err as Error).message).toMatch(message);
  });

  it("reads the document from @file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "arkveil-from-"));
    try {
      const file = join(dir, "t.json");
      writeFileSync(file, JSON.stringify(exported));
      const { ctx } = fakeContext();
      const body = await buildBodyFromDocument(ctx, { from: `@${file}` } as TestBodyOptions & { from: string }, none);
      expect(body.name).toBe("Region scoping");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("posts the document's body under --parent", async () => {
    let posted: unknown;
    const h = harness(() => ({ status: 200, body: tree() }));
    vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
      posted = await new Request(input, init).json();
      return new Response(JSON.stringify(tree()), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    await createTest(h.ctx, { parent: "f-9", from: JSON.stringify(exported) });
    expect(posted).toEqual({
      parentFolderId: "f-9",
      name: "Region scoping",
      description: "EU sees EU",
      tags: ["smoke"],
      status: "ENABLED",
      specification: READ_SPEC,
    });
  });

  it("still requires --name and --status without --from", async () => {
    const h = harness(() => undefined);
    await expect(createTest(h.ctx, { parent: "f-9", status: "DRAFT" })).rejects.toThrow(
      "required option '--name <name>' not specified",
    );
    await expect(createTest(h.ctx, { parent: "f-9", name: "n" })).rejects.toThrow(
      "required option '--status <status>' not specified",
    );
    expect(h.calls).toEqual([]);
  });
});
