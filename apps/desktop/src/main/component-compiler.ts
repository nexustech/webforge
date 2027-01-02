import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import type { CompileComponentOutcome } from "../shared/export-worker-protocol.js";
import type { AppFeature } from "./app-feature.js";
import { COMPONENT_COMPILER, createTextProcess, type TextFailure } from "./text-process.js";
import type { WorkerProcess } from "./worker-process.js";

export { COMPONENT_COMPILER } from "./text-process.js";

/** Why a component has no answer from the compiler: see {@link TextFailure}. */
type Failed = Omit<TextFailure, "type"> & { readonly type: "component-failed" };

/** A component's compiled module, why it's refused, or why there's no answer. */
type ComponentResult = CompileComponentOutcome | Failed;

/** Compiles a site's own components; see {@link createComponentCompiler}. */
export type ComponentCompiler = {
  /**
   * Compiles `source`, or answers at once what's known of it. `afresh`, one that failed is tried
   * again in a new process, whatever is known. Never rejects.
   */
  readonly compile: (
    source: string,
    options?: { readonly afresh?: boolean },
  ) => Promise<ComponentResult>;
  /** Forgets every source, and stops the process: the site has closed. */
  readonly forget: () => void;
};

/** How long one compile may take. The longest source took under a second in CI. */
const COMPILE_MS = 5_000;

/**
 * Compiles a site's own components (6.22, ADR 0028 point 1) in a utility process of their own: a
 * hostile source can hang it or fill its memory, and the canvas's styles, in another, carry on: see
 * {@link createTextProcess}, which says when it starts and stops.
 *
 * **A source that ran out of time or memory is tried once more,** when it's next asked for. Then
 * that answer is given at once, until the source changes, the site closes or it's asked for
 * `afresh`, as an export or a publish does before it goes on without it (#2163).
 *
 * `onCrash` hears of an exit while nothing was compiling.
 */
export function createComponentCompiler(
  startWorker: (serviceName: string) => WorkerProcess,
  onCrash: (exitCode: number) => void,
): ComponentCompiler {
  const process = createTextProcess<"compile-component">(
    {
      serviceName: COMPONENT_COMPILER,
      job: (source) => ({ type: "compile-component", source }),
      runMs: COMPILE_MS,
      triedTwice: true,
      sizeOf: (result) =>
        result.type === "component-compiled"
          ? result.code.length + JSON.stringify([result.found, result.places]).length
          : JSON.stringify(result).length,
      failed: "Webforge could not compile a site's own component",
    },
    startWorker,
    onCrash,
  );
  return {
    compile: async (source, options) => {
      // The compiler's own first check, made here so a longer one is never hashed or sent.
      if (source.length > COMPONENT_SOURCE_MAX) {
        return { type: "component-refused", refusals: [{ reason: "too-long" }] };
      }
      const result = await process.run(source, options);
      return result.type === "failed" ? { ...result, type: "component-failed" } : result;
    },
    forget: process.forget,
  };
}

/** The compiler as a feature: what it knows of a site's components goes as the site closes. */
export function componentCompilerFeature(compiler: ComponentCompiler): AppFeature {
  return { site: { closed: compiler.forget } };
}
