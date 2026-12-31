import { compileComponent } from "@webforge/pipeline/compile-component";
import { expect } from "vitest";
import type { ViewAnswer, ViewJob } from "../shared/component-view-protocol.js";
import { startView } from "./view-page.js";

/** Compiled as main has it compiled; `any` source that isn't one is given as it is. */
export function codeOf(source: string): string {
  const compiled = compileComponent(source);
  if (compiled.status !== "compiled") throw new Error(JSON.stringify(compiled.refusals));
  return compiled.code;
}

/** A job without its id, whichever kind it is. */
type AskedJob = ViewJob extends infer Job ? (Job extends ViewJob ? Omit<Job, "id"> : never) : never;

/** What a component's code is made a function of `names` as, from `address`, so an error's stack says where in it. */
type Run = (code: string, address: string, names: readonly string[]) => unknown;

/** What only a page of its own has: its code is given them, as Node's own must stay as they are. */
const ITS_OWN = ["Date", "Intl"] as const;

/** Node, as far as it's used here: this folder is a browser's code, so it has none of its types. */
const { process } = globalThis as unknown as {
  process: { getBuiltinModule(name: "node:vm"): { runInNewContext(code: string): object } };
};

/** Two lines further down than in a window, as `Function` puts two of its own first. */
const asFunction: Run = (code, address, names) =>
  new Function(...names, `${code}\n//# sourceURL=${address}`);

/** A window as the page uses it, and main at the other end of its `fetch`. */
export function page(modules: Readonly<Record<string, string>>, run: Run = asFunction) {
  const answers: ViewAnswer[] = [];
  const waiting: ((response: Response) => void)[] = [];
  let onAnswer: () => void = () => undefined;
  const scope: Record<string, unknown> = {
    ...process.getBuiltinModule("node:vm").runInNewContext("({ Date, Intl })"),
    JSON: { ...JSON, parse: JSON.parse, stringify: JSON.stringify },
    Reflect,
    TextEncoder,
    Response: class extends Response {},
    Blob: class {},
    Navigator: class {
      sendBeacon() {}
    },
    fetch: async (path: string, init?: { body: Uint8Array }) => {
      if (path === "/next") return new Promise<Response>((resolve) => waiting.push(resolve));
      answers.push(JSON.parse(new TextDecoder().decode(init?.body)));
      onAnswer();
      return new Response(null, { status: 204 });
    },
    document: {
      createElement: () => ({}),
      head: {
        append: (script: { src: string; onload(): void; onerror(): void }) => {
          const code = modules[script.src.slice("/c/".length, -".js".length)];
          if (code === undefined) return script.onerror();
          const loader = scope.__webforgeComponent as (body: unknown) => void;
          const names = ["module", "exports", "require", ...ITS_OWN];
          const body = run(code, script.src, names) as (...given: unknown[]) => void;
          loader((...given: unknown[]) => body(...given, ...ITS_OWN.map((name) => scope[name])));
          script.onload();
        },
      },
    },
  };
  startView(scope as unknown as Window & typeof globalThis);
  let jobs = 0;
  const ask = async (job: AskedJob) => {
    await expect.poll(() => waiting.length).toBe(1);
    const answered = new Promise<void>((resolve) => {
      onAnswer = resolve;
    });
    jobs += 1;
    waiting.shift()?.(new Response(JSON.stringify({ id: String(jobs), ...job })));
    await answered;
    return answers.at(-1);
  };
  return {
    draw: (module: string, values: Readonly<Record<string, unknown>> = {}) =>
      ask({ module, kind: "draw", values }),
    read: (module: string) => ask({ module, kind: "read" }),
    tryOut: (module: string, values: Readonly<Record<string, unknown>> = {}) =>
      ask({ module, kind: "try", values }),
    scope,
  };
}
