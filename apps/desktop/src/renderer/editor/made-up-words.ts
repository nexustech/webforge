import { type CommandHost, markMadeUp } from "@webforge/commands";
import type { NodeDoc } from "@webforge/model";
import { componentOfType } from "@webforge/site-components/catalogue-data";

/**
 * Marks what an AI made up in `node`'s starting words (#2169), as examples to check: `node`, in an
 * undo step's draft, is one the person has just placed. Nothing for one of Webforge's own, or for
 * words nobody has said are an AI's: they may be the person's.
 */
export function markMadeUpWords(
  { history, madeUp, catalogue }: Pick<CommandHost, "history" | "madeUp" | "catalogue">,
  node: NodeDoc,
): void {
  const own = componentOfType(history.document.getState(), node.type);
  const names = own === undefined ? undefined : madeUp.of(own)?.madeUp;
  if (names === undefined) return;
  const component = catalogue()[node.type];
  if (component !== undefined) markMadeUp(node, component, names);
}
