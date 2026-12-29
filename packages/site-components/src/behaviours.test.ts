import { describe, expect, it } from "vitest";
import { BEHAVIOUR_SCRIPTS } from "./behaviours.js";

// Each file of behaviours/ as Vite reads it: only here, in a test, so the package itself loads
// without Vite.
const FILES = import.meta.glob("./behaviours/*.js", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the behaviours (R7)", () => {
  it("are each file of behaviours/ as it is: after changing one, run `pnpm behaviours`", () => {
    const files = Object.fromEntries(
      Object.entries(FILES).map(([path, text]) => [path.replace(/^.*\/|\.js$/g, ""), text]),
    );

    expect(BEHAVIOUR_SCRIPTS).toEqual(files);
    expect(Object.keys(BEHAVIOUR_SCRIPTS)).toContain("menu");
  });

  // A tab's label, a caption or an id is a person's text, or a site's own component's (S22, #2164).
  it.each(Object.entries(BEHAVIOUR_SCRIPTS))("write text only as text: %s", (_name, script) => {
    expect(script).not.toMatch(
      /\b(?:innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|DOMParser|eval)\b|new Function|document\.write/,
    );
  });
});
