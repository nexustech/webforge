import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compileComponent } from "./compile-component.js";

/**
 * Compiles `source`, a site's own component, and runs it with the `modules` it asks for, as the
 * hidden view will (C3, #2161), for a test: what it exports, and what it asked for. Throws, saying
 * why, when it's refused.
 */
export function runComponent(source: string, modules: Readonly<Record<string, unknown>>) {
  const compiled = compileComponent(source);
  if (compiled.status !== "compiled") throw new Error(JSON.stringify(compiled.refusals));
  const asked: string[] = [];
  const module = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", "require", compiled.code)(
    module,
    module.exports,
    (name: string) => {
      asked.push(name);
      return modules[name];
    },
  );
  return { exports: module.exports, asked };
}

const ANSWERS = join(import.meta.dirname, "../test/answers");

/** A component an AI wrote in the trial of #3016, as it wrote it: `test/answers/README.md` lists them. */
export const trialAnswer = (name: string): string =>
  readFileSync(join(ANSWERS, `${name}.tsx.txt`), "utf8").replaceAll("\r\n", "\n");
