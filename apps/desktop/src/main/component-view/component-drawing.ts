import { COMPONENT_CONTRACT, createRecentlyUsed } from "@webforge/model";
import { sha256 } from "@webforge/storage/hash";
import type { DrawFailure, DrawnComponent, DrawResult } from "../../shared/ipc/components.js";
import type { CodeTrust } from "../code-trust.js";
import type { ComponentCompiler } from "../component-compiler.js";
import { logFailure } from "../log.js";
import { createSharedView, type SharedAnswer, type SharedViewDeps } from "./shared-view.js";

/** The most kept of what was drawn, in characters of HTML. */
const KEPT_MAX = 20_000_000;

const failed = (reason: DrawFailure): DrawResult => ({ status: "failed", reason });

/** What a compile without an answer is to who asked: the source's doing, or Webforge's own. */
const COMPILE_FAILURES = {
  timeout: "failing",
  memory: "failing",
  start: "start",
  worker: "unknown",
} as const satisfies Record<
  Extract<
    Awaited<ReturnType<ComponentCompiler["compile"]>>,
    { type: "component-failed" }
  >["reason"],
  DrawFailure
>;

/** What {@link createComponentDrawing} works with. */
export type ComponentDrawingDeps = SharedViewDeps & {
  readonly trust: Pick<CodeTrust, "trusted">;
  readonly compiler: Pick<ComponentCompiler, "compile">;
};

/** Draws a site's own components to HTML; see {@link createComponentDrawing}. */
export type ComponentDrawing = {
  /**
   * Draws `component`, of the site `projectId`, with `props`, a placed element's, or gives what it
   * drew with the same before, while that holds, even of a component found failing since. `afresh`,
   * one that failed is compiled in a new process and drawn alone in a new view, whatever is known.
   * Never rejects.
   */
  draw(
    projectId: string,
    component: DrawnComponent,
    props: Readonly<Record<string, unknown>>,
    options?: { readonly afresh?: boolean },
  ): Promise<DrawResult>;
  /**
   * Ends the view, every draw asked for so far answered `closed`: the editor's window has gone. What
   * was drawn is kept, and which components are failing.
   */
  stop(): void;
  /** As {@link stop}, and forgets all that: the site has closed. */
  forget(): void;
};

/** As its asker is told it, without whether it holds. */
const resultOf = (answer: SharedAnswer): DrawResult =>
  answer.status === "drawn" ? { status: "drawn", html: answer.html } : failed(answer.reason);

/**
 * Draws a site's own components (6.23, ADR 0028), and holds the checks every draw goes through,
 * whoever asks: the canvas (C4), and main's own preview and export (C5) and AI apps' tools (C11).
 *
 * 1. **Trust first.** Only code its owner wrote or confirmed on this computer is compiled or run,
 *    by the SHA-256 of its text, so the source may come with the call: another text isn't trusted,
 *    nor this one where it's only Custom Code that was.
 * 2. **Nothing the site's file says is believed:** its contract is one this Webforge has, its
 *    descriptor what one may be, and each value one its field may hold.
 * 3. **Nor what the view says:** its HTML is text to clean, never used as anything else here, and
 *    what the component says of itself must be what the site keeps of it.
 *
 * One hidden view draws them all (`shared-view.ts`, which says too which component is failing). It
 * starts at the first draw, and ends after a while without one, with the editor's window, and with
 * the site. What a component drew is kept in memory only, and so is why it has no drawing when that
 * is its own doing, so a value it can't draw costs one try.
 */
export function createComponentDrawing(deps: ComponentDrawingDeps): ComponentDrawing {
  /** What's known of one site, by what each drawing was made from. */
  const newSite = () => ({
    kept: createRecentlyUsed<SharedAnswer>(KEPT_MAX, (answer) =>
      answer.status === "drawn" ? answer.html.length : answer.reason.length,
    ),
    underWay: new Map<string, Promise<DrawResult>>(),
    /** The components last answered `failing` for their compile, by module. */
    uncompiled: new Set<string>(),
    view: createSharedView(deps),
  });
  let site = newSite();

  const drawNew = async (
    { source, descriptor }: DrawnComponent,
    values: Readonly<Record<string, unknown>>,
    module: string,
    key: string,
    asker: typeof site,
    afresh: boolean,
  ): Promise<DrawResult> => {
    const compiled = await deps.compiler.compile(source, { afresh });
    // The compiler stops with the site, whatever it says of a source it had then.
    if (asker !== site) return failed("closed");
    if (compiled.type === "component-failed") {
      const reason = compiled.again ? "stopped" : COMPILE_FAILURES[compiled.reason];
      if (reason === "failing") asker.uncompiled.add(module);
      return failed(reason);
    }
    // Whoever was told it's failing asks again.
    if (asker.uncompiled.delete(module)) deps.onSpoiled();
    if (compiled.type === "component-refused") return failed("compile");
    const answer = await asker.view.draw({
      module,
      code: compiled.code,
      values,
      descriptor,
      afresh,
    });
    asker.kept.set(key, answer);
    return resultOf(answer);
  };

  return {
    async draw(projectId, component, props, { afresh = false } = {}) {
      const asker = site;
      const { source, contract, descriptor } = component;
      try {
        const trusted = await deps.trust.trusted(projectId);
        // As a component's: the same text kept as Custom Code is no yes to run it here (#2165).
        if (!trusted(source, "component")) return { status: "untrusted" };
      } catch (error) {
        logFailure("Webforge could not read which code is trusted", error);
        return failed("unknown");
      }
      if (contract > COMPONENT_CONTRACT) return failed("newer");
      // Loaded at the first draw: main's start-up has no use for the catalogue (#892).
      const { definedDescriptorSchema, drawnValues } = await import(
        "@webforge/site-components/catalogue-data"
      );
      if (!definedDescriptorSchema.safeParse(descriptor).success) return failed("definition");
      const values = drawnValues(descriptor, props);
      const key = sha256(JSON.stringify([source, contract, descriptor, values]));
      const module = sha256(source);
      const kept = asker.kept.get(key);
      const holds = kept?.holds() ? kept : undefined;
      // Before the mark, which says nothing of a good drawing: a build's one more try is for a draw.
      if (holds?.status === "drawn") return resultOf(holds);
      if (!afresh && asker.view.marked(module)) return failed("failing");
      if (!afresh && holds !== undefined) return resultOf(holds);
      // One asked for afresh isn't the one under way, which may be the try that fails.
      const asking = afresh ? `${key} afresh` : key;
      const known = asker.underWay.get(asking);
      if (known !== undefined) return known;
      const result = drawNew(component, values, module, key, asker, afresh).finally(() =>
        asker.underWay.delete(asking),
      );
      asker.underWay.set(asking, result);
      return result;
    },
    // Each is first a new `site`, which every draw that compiles then finds is no longer its own.
    stop: () => {
      const { view } = site;
      site = { ...site, underWay: new Map() };
      view.stop();
    },
    forget: () => {
      const { view } = site;
      site = newSite();
      view.stop();
    },
  };
}
