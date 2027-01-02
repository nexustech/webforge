import type { ComponentProblem } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { withTypes } from "./with-types.js";

const join = (
  told: ComponentProblem[],
  found: ComponentProblem[],
  {
    inDescription = [],
    descriptionRead = true,
  }: { inDescription?: ComponentProblem[]; descriptionRead?: boolean } = {},
) => withTypes(told, { found, inDescription }, { descriptionRead });

const other = (line: number, alsoOn?: number[]): ComponentProblem => ({
  code: "type-other",
  line,
  ...(alsoOn && { alsoOn }),
  details: "TypeScript's words",
});

describe("a check's problems with its types' (#2167)", () => {
  it("has a name both found once, on TypeScript's lines, and as the check saw it", () => {
    const told: ComponentProblem[] = [
      {
        code: "no-such-field",
        name: "titel",
        line: 3,
        alsoOn: [9],
        guessed: true,
        when: "emptied",
      },
    ];
    expect(join(told, [{ code: "no-such-field", name: "titel", line: 9 }])).toEqual([
      { code: "no-such-field", name: "titel", line: 9, when: "emptied" },
    ]);
  });

  it("keeps a guess TypeScript says nothing of, and another name's", () => {
    const told: ComponentProblem[] = [
      { code: "no-such-field", name: "titel", line: 3, guessed: true },
    ];
    const typed: ComponentProblem = { code: "no-such-field", name: "titl", line: 9 };
    expect(join(told, [typed])).toEqual([...told, typed]);
  });

  it("says nothing more of a line with an error on it, and the rest of its lines", () => {
    const told: ComponentProblem[] = [{ code: "network", name: "fetch", line: 4, alsoOn: [6] }];
    expect(join(told, [other(4)])).toEqual(told);
    expect(join(told, [other(4, [5, 6])])).toEqual([...told, other(5)]);
    // A warning doesn't hide another.
    const warned: ComponentProblem[] = [{ code: "clock", line: 4 }];
    expect(join(warned, [other(4)])).toEqual([...warned, other(4)]);
  });

  it("says nothing of code that can't be read", () => {
    const told: ComponentProblem[] = [{ code: "tags", name: "</b>", line: 4 }];
    expect(join(told, [other(8)], { inDescription: [other(9)], descriptionRead: false })).toEqual(
      told,
    );
  });

  it("speaks of the description only where nothing else has read it", () => {
    expect(join([], [], { inDescription: [other(2)] })).toEqual([]);
    expect(join([], [], { inDescription: [other(2)], descriptionRead: false })).toEqual([other(2)]);
  });
});
