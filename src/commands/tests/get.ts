import type { CliContext } from "../../lib/context.js";
import { findTest, toExportDocument } from "./_export.js";
import { fetchTests } from "./export.js";

/** `tests get <test>` — one test by test id, node id or exact name. */
export async function getTest(ctx: CliContext, ref: string): Promise<void> {
  const doc = toExportDocument(findTest(await fetchTests(ctx), ref));
  ctx.out.data(doc, (o) => {
    const rows: [string, string][] = [
      ["Name", doc.name],
      ["Id", doc.id ?? ""],
      ["Node id", doc.nodeId ?? ""],
      ["Folder", doc.folderPath && doc.folderPath.length > 0 ? doc.folderPath.join(" / ") : o.c.dim("(root)")],
      ["Status", doc.status],
      ["Type", String(doc.specification["type"] ?? "")],
      ["Tags", doc.tags.length > 0 ? doc.tags.join(", ") : o.c.dim("—")],
    ];
    if (doc.description) rows.push(["Description", doc.description]);
    const width = Math.max(...rows.map(([k]) => k.length));
    return [
      ...rows.map(([k, v]) => `${o.c.dim(k.padEnd(width))}  ${v}`),
      "",
      o.c.bold("Specification"),
      JSON.stringify(doc.specification, null, 2),
    ].join("\n");
  });
}
