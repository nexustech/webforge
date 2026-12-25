import { join } from "node:path";
import { crashReportFiles } from "../app-output.js";
import { editor } from "./editor.js";
import type { WebforgeApp } from "./launch.js";
import { expect, test as fixture } from "./test.js";

// The component compiler (6.22, ADR 0028 point 1), as it's built: a utility process that only
// compiles a site's own components. The test starts the built process itself, under its own name, as
// main does (component-compiler.ts), to see how each goes; component-view.spec.ts draws through it.
// A hostile source takes that process alone: the canvas's styles carry on, and no crash is written.

const CARD = `import { useId } from "react";
type Props = { title: string };
export default ({ title }: Props) => <h2 id={useId()}>{title}</h2>;
`;

/** Within the cap, but each `a` compiles to a name of 10,000 characters: hundreds of megabytes. */
const HUGE = `import { ${"x".repeat(10_000)} as a } from "react";\n${"a;".repeat(42_000)}`;

/** Read again for each level by the compiler: minutes of work in 126 characters. */
const HUNG = `${"(a=".repeat(25)}1${")=>1".repeat(25)}`;

const test = fixture.extend({
  launch: async ({ launch, folder }, use) => {
    await use({ ...launch, userDataDir: join(folder, "user-data") });
  },
});

/** What came of one source in a new process: its answer, or how the process went. */
type Answer = {
  readonly type: string;
  readonly code?: string;
  readonly exitCode?: number;
  /** From starting the process to its answer. */
  readonly ms: number;
};

/** Compiles `source` in a new process, stopped after its answer, or after `stopAfterMs`. */
function compileInNewProcess(
  app: WebforgeApp,
  source: string,
  stopAfterMs = 30_000,
): Promise<Answer> {
  return app.evaluate(
    ({ app: electronApp, utilityProcess }, { source, stopAfterMs }) =>
      new Promise<Answer>((resolve) => {
        const began = performance.now();
        const child = utilityProcess.fork(
          `${electronApp.getAppPath()}/out/main/component-compiler.js`,
          [],
          { serviceName: "Webforge component compiler" },
        );
        let answer: Omit<Answer, "ms"> | undefined;
        const stop = setTimeout(() => {
          answer = { type: "stopped" };
          child.kill();
        }, stopAfterMs);
        child.on("message", ({ outcome }: { outcome: Omit<Answer, "ms"> }) => {
          answer = outcome;
          child.kill();
        });
        child.on("exit", (exitCode) => {
          clearTimeout(stop);
          const ms = Math.round(performance.now() - began);
          resolve({ ...(answer ?? { type: "ended", exitCode }), ms });
        });
        child.postMessage({ message: "job", id: 0, job: { type: "compile-component", source } });
      }),
    { source, stopAfterMs },
  );
}

test("compiles a component, and a hostile one ends its own process alone", async ({
  app,
  page,
  folder,
}, info) => {
  const card = await compileInNewProcess(app, CARD);
  expect(card).toMatchObject({ type: "component-compiled" });
  expect(card.code).toContain("require('react/jsx-runtime')");
  info.annotations.push({
    type: "First compile, with its process's start",
    description: `${card.ms} ms`,
  });

  // V8 holds the thread to its memory only as it clears it: usually it ends the process first (each
  // system with a code of its own), and sometimes the compiler gets to refuse the size.
  const huge = await compileInNewProcess(app, HUGE);
  expect(["ended", "component-refused"]).toContain(huge.type);
  expect(huge.exitCode).not.toBe(0);
  expect(await compileInNewProcess(app, HUNG, 5_000)).toMatchObject({ type: "stopped" });

  // The canvas's styles are compiled in another process, which nothing happened to.
  await editor(page).addFromPanel("Sections", "Hero");
  await expect(editor(page).canvas.locator(".hero").first()).toHaveCSS("display", "grid");
  expect(await compileInNewProcess(app, CARD)).toMatchObject({ type: "component-compiled" });

  expect(crashReportFiles(join(folder, "user-data"))).toEqual([]);
});
