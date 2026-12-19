import { describe, expect, it } from "vitest";
import {
  findClassRuleViolations,
  formatClassRuleViolations,
  isClassCheckedFile,
} from "./class-rules.js";

describe("class names: one focus style, never hidden (#1734)", () => {
  /** Each finding as [line, class, rule, reason when let through]. */
  const found = (source: string, file = "a/Panel.tsx") =>
    findClassRuleViolations(source, file).map((v) => [v.line, v.className, v.rule, v.escaped]);

  it("fails `outline-none` with nothing in its place, in an attribute or a constant", () => {
    expect(found('const a = <button className="rounded outline-none" />;')).toEqual([
      [1, "outline-none", "focus hidden", undefined],
    ]);
    expect(
      found('export const row = "flex h-7 focus-visible:outline-hidden";', "a/styles.ts"),
    ).toEqual([[1, "focus-visible:outline-hidden", "focus hidden", undefined]]);
  });

  it("passes it beside the focus outline, in one element's classes however they're written", () => {
    expect(found('const a = <b className="outline-none focus-visible:focus-ring" />;')).toEqual([]);
    const split = [
      "const a = cn(",
      '  "flex outline-none",',
      '  inset ? "focus-visible:focus-ring-inset" : "focus-visible:focus-ring",',
      "  className,",
      ");",
    ].join("\n");
    expect(found(split)).toEqual([]);
    // Another element's outline doesn't count.
    const two = ['const a = cn("outline-none");', 'const b = cn("focus-visible:focus-ring");'].join(
      "\n",
    );
    expect(found(two)).toEqual([[1, "outline-none", "focus hidden", undefined]]);
  });

  it("reads a template literal's classes as one element's, inside a call or not", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source's own placeholder, for the parser.
    const hole = "${size}";
    expect(found(`const a = <b className={\`flex outline-none ${hole}\`} />;`)).toEqual([
      [1, "outline-none", "focus hidden", undefined],
    ]);
    expect(
      found(`const a = <b className={\`outline-none ${hole} focus-visible:focus-ring\`} />;`),
    ).toEqual([]);
    expect(found(`const a = cn(\`outline-none ${hole}\`, "focus-visible:focus-ring");`)).toEqual(
      [],
    );
    expect(found(`const a = \`${hole} focus-visible:ring-2\`;`)).toEqual([
      [1, "focus-visible:ring-2", "second focus style", undefined],
    ]);
  });

  it("lets one through with what shows its focus, and lists it; never without a reason", () => {
    const escaped = [
      "// focus: shown by the row's highlight",
      'const ROW = "flex outline-none data-[highlighted]:bg-accent";',
    ].join("\n");
    expect(found(escaped, "a/styles.ts")).toEqual([
      [2, "outline-none", "focus hidden", "the row's highlight"],
    ]);
    const inJsx = [
      "const a = (",
      "  <div>",
      "    {/* focus: shown by the page it starts reading at */}",
      '    <main tabIndex={-1} className="outline-none" />',
      "  </div>",
      ");",
    ].join("\n");
    expect(found(inJsx)).toEqual([
      [4, "outline-none", "focus hidden", "the page it starts reading at"],
    ]);
    const bare = ["// focus: shown by", 'const ROW = "outline-none";'].join("\n");
    expect(found(bare, "a/styles.ts")).toEqual([[2, "outline-none", "focus hidden", undefined]]);
  });

  it("fails a second focus style, a ring or an outline of its own, but not other rings", () => {
    const source = [
      'const a = <b className="focus-visible:ring-2 focus-visible:ring-ring" />;',
      'const b = <b className="group-focus-visible:outline-2" />;',
      'const c = <li className="has-[:focus-visible]:outline-ring has-[input:focus-visible]:ring-2" />;',
      // An error's ring and a drop target's outline aren't the focus.
      'const d = <b className="aria-invalid:ring-2 aria-invalid:ring-destructive" />;',
      'const e = <b className="outline-2 -outline-offset-2 outline-ring" />;',
    ].join("\n");
    expect(found(source)).toEqual([
      [1, "focus-visible:ring-2", "second focus style", undefined],
      [1, "focus-visible:ring-ring", "second focus style", undefined],
      [2, "group-focus-visible:outline-2", "second focus style", undefined],
      [3, "has-[:focus-visible]:outline-ring", "second focus style", undefined],
      [3, "has-[input:focus-visible]:ring-2", "second focus style", undefined],
    ]);
  });

  it("checks sources, not tests, stories or declarations", () => {
    expect(isClassCheckedFile("menu-styles.ts")).toBe(true);
    expect(isClassCheckedFile("Panel.tsx")).toBe(true);
    expect(isClassCheckedFile("Panel.test.tsx")).toBe(false);
    expect(isClassCheckedFile("Panel.stories.tsx")).toBe(false);
    expect(isClassCheckedFile("env.d.ts")).toBe(false);
  });

  it("formats one line per class, saying what to do", () => {
    const message = formatClassRuleViolations([
      {
        file: "a/Panel.tsx",
        line: 3,
        rule: "focus hidden",
        className: "outline-none",
        message: "hides the keyboard's focus",
      },
    ]);
    expect(message).toContain("Found 1 class name(s)");
    expect(message).toContain("a/Panel.tsx:3  outline-none hides the keyboard's focus");
  });
});
