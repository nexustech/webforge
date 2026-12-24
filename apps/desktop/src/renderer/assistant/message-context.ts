import { isPageIn, type SiteDoc } from "@webforge/model";
import type { MessageContext } from "../../shared/ipc/assistant.js";
import { selectedOn } from "../editor/field-target.js";
import type { Selected } from "./assistant-state.js";

/**
 * What the assistant is told of `selected`, an element as the canvas shows it on a page of `site`
 * (#2818): its id where the commands find it, and the place that is when it isn't the page itself.
 * A linked copy is the page's, by its own id; what's in it is its shared section's. A page or an
 * element the site no longer has is left out.
 */
export function messageContext(site: SiteDoc, { pageId, nodeId }: Selected): MessageContext {
  if (pageId === undefined || !isPageIn(site.pages, pageId)) return {};
  const found = selectedOn(site, pageId, nodeId ?? null);
  if (found === undefined) return { pageId };
  const { home, inCopy, node } = found;
  if (home === "header" || home === "footer") {
    return { pageId, location: { kind: "layout", part: home }, nodeId: node.props.id };
  }
  if (inCopy === undefined) return { pageId, nodeId: node.props.id };
  const { copy, shared } = inCopy;
  return node === shared.section
    ? { pageId, nodeId: copy.props.id }
    : {
        pageId,
        location: { kind: "shared", sharedSectionId: shared.id },
        nodeId: node.props.id,
      };
}
