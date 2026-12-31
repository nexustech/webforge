import { markMadeUp } from "@webforge/commands";
import type { NodeDoc } from "@webforge/model";
import { componentOfType } from "@webforge/site-components/catalogue-data";
import type { EditorSession } from "./editor-session.js";

/**
 * Marks what an AI made up in `node`'s starting words (#2169), as examples to check: `node`, in an
 * undo step's draft, is one the person has just placed. Nothing for one of Webforge's own, or one no
 * AI wrote since the app opened.
 */
export function markMadeUpWords(
  { history, madeUp, catalogue }: Pick<EditorSession, "history" | "madeUp" | "catalogue">,
  node: NodeDoc,
): void {
  const own = componentOfType(history.document.getState(), node.type);
  const names = own === undefined ? undefined : madeUp.of(own);
  const component = catalogue()[node.type];
  if (names !== undefined && component !== undefined) markMadeUp(node, component, names);
}
