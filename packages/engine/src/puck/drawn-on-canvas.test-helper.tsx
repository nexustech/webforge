import type { NodeDoc } from "@webforge/model";
import { type RenderContext, siteLibrary } from "@webforge/site-components";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toPuckConfig } from "./config.js";
import { fixedRenderContext } from "./render-context-store.js";

/** `node` drawn as the canvas draws it, through the Puck config the engine gives Puck. */
export function drawnOnCanvas(node: NodeDoc, context: RenderContext): string {
  const config = toPuckConfig(
    siteLibrary,
    () => 0,
    fixedRenderContext(() => context),
  );
  const render = config.components[node.type]?.render as
    | ((props: Record<string, unknown>) => ReactNode)
    | undefined;
  if (render === undefined) throw new Error(`no Puck component for ${node.type}`);
  return renderToStaticMarkup(render({ ...node.props, puck: {} }));
}
