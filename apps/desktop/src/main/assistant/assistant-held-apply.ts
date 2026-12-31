import { z } from "zod";
import type { HeldChange, ReplyStep } from "../../shared/ipc/assistant.js";
import { callTool, type HeldCall, type ToolClient, textOf } from "./assistant-calls.js";

/**
 * A reply's held changes applied (6.9e, #2004): each asked again of the site itself, with the ids
 * the draft made paired with the ones the site makes, and what a held change made read off the
 * draft straight after it. Loaded with the loop, which reads the draft's snapshots, or when
 * changes are first applied: never at start-up (#892).
 */

/**
 * Applies a reply's held changes (6.9e): each asked again, in order, of the site itself, so it's
 * planned against the site as it is now and becomes the undo step it would have been, asking the
 * person where it would. One the site no longer allows, or any after its site closed, is refused.
 */
export async function applyHeld(
  tools: ToolClient,
  calls: readonly HeldCall[],
  stillOpen: () => boolean,
): Promise<{ readonly steps: ReplyStep[]; readonly refused: HeldChange[] }> {
  const steps: ReplyStep[] = [];
  const refused: HeldChange[] = [];
  const context = { tools, signal: new AbortController().signal };
  /**
   * The ids the draft made, each to the one its replay made on the site: a new element or page
   * gets a new id each time it's made, so later calls naming the draft's are given the site's
   * (#1059's review). Its children's too, read from both trees.
   */
  const ids = new Map<string, string>();
  for (const call of calls) {
    const input = withIds(call.input, ids);
    const answered = stillOpen()
      ? await callTool(context, call.name, JSON.stringify(input))
      : undefined;
    if (answered?.step === undefined) {
      refused.push(call.change);
      continue;
    }
    steps.push(answered.step);
    if (call.made !== undefined && answered.made !== undefined) {
      ids.set(call.made, answered.made);
      await pairTrees(tools, call, answered.made, ids);
    }
  }
  return { steps, refused };
}

/** `input` with each string that's a draft's id as the site's: exact values, however deep. */
function withIds(input: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof input === "string") return ids.get(input) ?? input;
  if (Array.isArray(input)) return input.map((each) => withIds(each, ids));
  if (typeof input === "object" && input !== null) {
    return Object.fromEntries(
      Object.entries(input).map(([key, each]) => [key, withIds(each, ids)]),
    );
  }
  return input;
}

/** The page tree of page `pageId` through `tools`, or none. */
async function treeOf(tools: ToolClient, pageId: string): Promise<unknown> {
  try {
    const text = textOf(
      await tools.callTool({ name: "pageTree", arguments: { location: { kind: "page", pageId } } }),
    );
    const answer = z
      .looseObject({ status: z.literal("done"), data: z.unknown() })
      .safeParse(JSON.parse(text));
    return answer.success ? answer.data.data : undefined;
  } catch {
    return undefined;
  }
}

/** The object in `tree` whose `id` is `id`, however deep. */
function nodeOf(tree: unknown, id: string): unknown {
  if (Array.isArray(tree)) {
    for (const each of tree) {
      const found = nodeOf(each, id);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (typeof tree !== "object" || tree === null) return undefined;
  if ("id" in tree && tree.id === id) return tree;
  return nodeOf(Object.values(tree), id);
}

/** Pairs each id in the draft's `draft` with the site's in `site`, the same shape in step. */
function pairIds(draft: unknown, site: unknown, ids: Map<string, string>): void {
  if (Array.isArray(draft) && Array.isArray(site)) {
    for (const [index, each] of draft.entries()) pairIds(each, site[index], ids);
    return;
  }
  if (typeof draft !== "object" || draft === null || typeof site !== "object" || site === null) {
    return;
  }
  const theirs = new Map(Object.entries(site));
  // Not the same kind of element: they aren't each other's, and neither are their children.
  const type = Object.entries(draft).find(([key]) => key === "type")?.[1];
  // One of the site's own made in the draft has a new type on the site, paired already (#2169).
  if (type !== undefined && withIds(type, ids) !== theirs.get("type")) return;
  for (const [key, value] of Object.entries(draft)) {
    const other = theirs.get(key);
    if (key === "id" && typeof value === "string" && typeof other === "string") {
      if (!ids.has(value)) ids.set(value, other);
    } else {
      pairIds(value, other, ids);
    }
  }
}

/**
 * `call` with what it made as the draft has it now, straight after it (#1059's review): a new
 * page's tree, or a new element's subtree, read through the reply's stage.
 */
export async function withSnapshot(draft: ToolClient, call: HeldCall): Promise<HeldCall> {
  const page = call.change.target?.pageId;
  if (call.made === undefined || page === undefined) return call;
  const tree = await treeOf(draft, page);
  const snapshot = call.made === page ? tree : nodeOf(tree, call.made);
  return snapshot === undefined ? call : { ...call, snapshot };
}

/**
 * Pairs the ids within what `call` made on the draft, as its snapshot has them, and what its
 * replay made on the site (`made`): a new page's elements, or a new element's children. The
 * same command made both, so they're the same shape, unless a type differs.
 */
async function pairTrees(
  site: ToolClient,
  call: HeldCall,
  made: string,
  ids: Map<string, string>,
): Promise<void> {
  const draftPage = call.change.target?.pageId;
  if (draftPage === undefined || call.snapshot === undefined) return;
  const siteTree = await treeOf(site, ids.get(draftPage) ?? draftPage);
  pairIds(call.snapshot, call.made === draftPage ? siteTree : nodeOf(siteTree, made), ids);
}
