import type { NodeDoc } from "@webforge/model";
import { Window } from "happy-dom";
import { afterEach } from "vitest";
import { BEHAVIOUR_SCRIPTS } from "./behaviours.js";
import { siteLibrary } from "./catalogue/index.js";
import type { ComponentDef } from "./component-def.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import type { BehaviourName, RenderContext, ResolvedImage } from "./schema.js";

// The site components' test kit (#1982): a page to query, a component rendered from its defaults,
// and a behaviour run on a page, where each test had its own. For this package's tests only; it
// imports Vitest, so it is a `.test-helper.ts` (left out of coverage, never in the app).

/** What a happy-dom window is opened with: its address, size and settings. */
type WindowOptions = ConstructorParameters<typeof Window>[0];

const opened: Window[] = [];
// Registered once per test file: Vitest loads each file's modules afresh.
afterEach(async () => {
  for (const happy of opened.splice(0)) await happy.happyDOM.close();
});

/**
 * A happy-dom window of its own, closed after the test. Open it inside a test only: the kit closes
 * every window after each test, so one opened at a describe's level, in `beforeAll` or as the
 * module loads would be closed after the first.
 */
export function openWindow(options?: WindowOptions): Window {
  const happy = new Window(options);
  opened.push(happy);
  return happy;
}

/** A page of `html` in a window of its own, to query: inside a test only, as {@link openWindow}. */
export function pageOf(html: string, options?: WindowOptions) {
  const { document } = openWindow(options);
  document.body.innerHTML = html;
  return document;
}

/**
 * The component `type` with `props` over its defaults, as the export renders it (with the editor's
 * render context unless `context` is given). Its id is `type` in kebab case (`PriceList` is
 * `price-list`, as `pnpm new-component` names its files) unless `props` sets one.
 */
export function renderComponent(
  type: string,
  props: Readonly<Record<string, unknown>> = {},
  context: RenderContext = EDITOR_RENDER_CONTEXT,
): string {
  const defaults = siteLibrary.components[type]?.defaults;
  const id = typeof props.id === "string" ? props.id : kebab(type);
  const node: NodeDoc = { type, props: { ...defaults, ...props, id } };
  return renderNodesToHtml([node], siteLibrary, context);
}

/** `type` with its defaults and `props`; its id is `type` unless `props` sets one. */
export const siteNode = (type: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type,
  props: { ...siteLibrary.components[type]?.defaults, id: type, ...props },
});

/** `nodes` as the export draws them, in a page to query: inside a test only, as {@link pageOf}. */
export const drawnPage = (nodes: readonly NodeDoc[], context: Partial<RenderContext> = {}) =>
  pageOf(renderNodesToHtml(nodes, siteLibrary, { ...EDITOR_RENDER_CONTEXT, ...context }));

/** The library's component `type`. */
export function definitionOf(type: string): ComponentDef {
  const def = siteLibrary.components[type];
  if (def === undefined) throw new Error(`No ${type}`);
  return def;
}

/** A picture `width` × `height` as a component is given it, `more` over what it has. */
export const testPicture = (
  width: number,
  height: number,
  more: Partial<ResolvedImage> = {},
): ResolvedImage => ({
  sources: [],
  src: "shot.jpg",
  fallback: { type: "image/jpeg", srcset: `shot.jpg ${width}w` },
  width,
  height,
  alt: "Our shop",
  ...more,
});

/** `type` in kebab case, split before each capital as `namesOf` in `tools/src/lib/names.ts` does. */
const kebab = (type: string) =>
  type
    .split(/(?=[A-Z])/)
    .map((word) => word.toLowerCase())
    .join("-");

/**
 * The DOM's names a behaviour is given from its window, beside `document` and `window`: what the
 * scripts in `behaviours/` refer to. Timers and observers are Node's, or a test's own through
 * `globals`.
 */
const DOM_NAMES = [
  "Node",
  "Element",
  "Event",
  "HTMLElement",
  "HTMLAnchorElement",
  "HTMLDetailsElement",
  "HTMLDialogElement",
  "HTMLFormElement",
  "HTMLImageElement",
  "HTMLLinkElement",
  "HTMLTemplateElement",
] as const;

/**
 * Runs the behaviour `name` on `window`'s page, as a classic script would run there: `document`,
 * `window` and the DOM's names come from `window`; `globals` adds names or replaces them (a fake
 * IntersectionObserver, `ResizeObserver: undefined` for a browser without one).
 */
export function runBehaviour(
  name: BehaviourName,
  window: object,
  globals: Readonly<Record<string, unknown>> = {},
): void {
  const given: Record<string, unknown> = {
    document: Reflect.get(window, "document"),
    window,
    ...Object.fromEntries(DOM_NAMES.map((each) => [each, Reflect.get(window, each)])),
    ...globals,
  };
  new Function(...Object.keys(given), BEHAVIOUR_SCRIPTS[name])(...Object.values(given));
}
