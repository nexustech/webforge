import { describe, expect, it } from "vitest";
import { WORKER_JOBS } from "./export-worker-protocol.js";
import { publishChannels } from "./ipc/publish.js";
import { siteChannels } from "./ipc/site.js";
import { whatToFixSchema } from "./what-to-fix.js";

/** Each schema that names what a failed run asks the person to fix, with a failed value of its own. */
const SCHEMAS = [
  {
    name: "the export worker's outcome",
    schema: WORKER_JOBS.export.outcome,
    failed: { type: "failed", code: "reserved-name", detail: "reserved-name" },
  },
  {
    name: "the publish job's outcome",
    schema: WORKER_JOBS.publish.outcome,
    failed: { type: "failed", code: "reserved-name", detail: "reserved-name" },
  },
  {
    name: "export's result",
    schema: siteChannels.export.response,
    failed: { status: "failed", reason: "reserved-name" },
  },
  {
    name: "publish's result",
    schema: publishChannels.publish.response,
    failed: { status: "failed", reason: "reserved-name" },
  },
] as const;

const LONGEST = "a".repeat(500);

describe.each(SCHEMAS)("$name's failed value", ({ schema, failed }) => {
  it("is accepted with neither, either or both of the page and the image", () => {
    expect(schema.safeParse(failed).success).toBe(true);
    expect(schema.safeParse({ ...failed, page: "Contact" }).success).toBe(true);
    expect(schema.safeParse({ ...failed, image: "media-1" }).success).toBe(true);
    expect(schema.safeParse({ ...failed, page: LONGEST, image: LONGEST }).success).toBe(true);
    const card = { page: "Contact", item: "Price card" };
    expect(schema.safeParse({ ...failed, ...card }).success).toBe(true);
    expect(schema.safeParse({ ...failed, item: "Price card", place: "header" }).success).toBe(true);
  });

  it("is refused past 500 characters, with a value that isn't text, or with an unknown key", () => {
    expect(schema.safeParse({ ...failed, page: `${LONGEST}a` }).success).toBe(false);
    expect(schema.safeParse({ ...failed, image: `${LONGEST}a` }).success).toBe(false);
    expect(schema.safeParse({ ...failed, page: 1 }).success).toBe(false);
    expect(schema.safeParse({ ...failed, image: null }).success).toBe(false);
    // Each failed branch was strict before the shared shape (#2685), and stays so.
    expect(schema.safeParse({ ...failed, section: "Hero" }).success).toBe(false);
  });

  // Spreading `whatToFixSchema.shape` keeps zod's own field schemas, so a branch that writes the
  // fields out again fails here: a fifth copy can't come back unseen (#2685). Should zod stop keeping
  // the instances, check it at the type level instead of deleting this.
  it("takes the page and the image from the shared shape", () => {
    const { page, image } = whatToFixSchema.shape;
    const shapes = schema.options.map((option): Record<string, unknown> => option.shape);
    expect(shapes.some((shape) => shape["page"] === page && shape["image"] === image)).toBe(true);
  });
});
