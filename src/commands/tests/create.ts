import type { CliContext } from "../../lib/context.js";
import { unwrap } from "../../lib/api-client.js";
import { UsageError } from "../../lib/errors.js";
import { renderTree } from "../_render.js";
import { buildTestBody, type TestBodyOptions } from "./_body.js";
import { buildBodyFromDocument } from "./_from.js";
import type {
  CreateTestBody,
  CreateTestRequest,
  ResolvedNavigationTree,
  TestBody,
} from "../../lib/types.js";

export interface CreateTestOptions extends Omit<TestBodyOptions, "name" | "status"> {
  parent: string;
  /** One export document (inline JSON, @file or -); flags override its fields. */
  from?: string;
  name?: string;
  status?: TestBodyOptions["status"];
}

/** Whether a flag was set on the command line rather than left at its default. */
export type ExplicitFlag = (key: keyof TestBodyOptions) => boolean;

/** Create a navigation test (POST /navigation/tests). */
export async function createTest(
  ctx: CliContext,
  options: CreateTestOptions,
  explicit: ExplicitFlag = (key) => options[key] !== undefined,
): Promise<void> {
  const body: CreateTestBody = {
    parentFolderId: options.parent,
    ...(await resolveBody(ctx, options, explicit)),
  };

  const client = await ctx.getClient({ requireAuth: true });
  const spinner = ctx.out.spinner("Creating test…");
  let tree: ResolvedNavigationTree;
  try {
    // The generated union names the `type` discriminator after the schema
    // ("ActionAccessTestSpecification"); the wire value is the subtype name.
    tree = await unwrap(
      client.POST("/api/v1/navigation/tests", { body: body as unknown as CreateTestRequest }),
      "POST",
    );
    spinner.stop();
  } catch (err) {
    spinner.fail("Could not create test.");
    throw err;
  }
  ctx.out.success(`Created test "${body.name}".`);
  ctx.out.data(tree, (o) => renderTree(o, tree));
}

/**
 * `--name` and `--status` are required unless `--from` supplies them — commander
 * cannot express that, so the check lives here, in commander's wording.
 */
export async function resolveBody(
  ctx: CliContext,
  options: CreateTestOptions,
  explicit: ExplicitFlag,
): Promise<TestBody> {
  if (options.from !== undefined) {
    return buildBodyFromDocument(ctx, options as TestBodyOptions & { from: string }, explicit);
  }
  if (options.name === undefined) {
    throw new UsageError("required option '--name <name>' not specified", "Or pass --from with an exported test.");
  }
  if (options.status === undefined) {
    throw new UsageError("required option '--status <status>' not specified", "Or pass --from with an exported test.");
  }
  return buildTestBody(ctx, { ...options, name: options.name, status: options.status });
}
