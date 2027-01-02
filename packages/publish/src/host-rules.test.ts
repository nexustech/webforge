import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mendFrom } from "./host-rules.js";
import { withRedirectRules } from "./htaccess.js";

const bytes = (text: string) => new TextEncoder().encode(text);

/** A line of an owner's file, letters of more than one byte in it too. */
const line = fc.oneof(
  fc.constantFrom("AuthType Basic", "RewriteEngine On", "# Café, ägare", "", "<IfModule x>"),
  fc.string({ unit: "binary", maxLength: 12 }).map((text) => text.replace(/[\r\n\uFEFF]/g, "")),
);
const linesOf = (maxLength: number) =>
  fc
    .tuple(fc.array(line, { minLength: 1, maxLength }), fc.constantFrom("\n", "\r\n"))
    .map(([lines, newline]) => `${lines.join(newline)}${newline}`)
    // Blank lines alone are nothing of the owner's to lose.
    .filter((text) => text.trim() !== "");
const rules = fc.option(
  fc.constantFrom("Redirect 301 /a /b", "RewriteEngine On\nRewriteRule ^é$ /x"),
  { nil: undefined },
);
const at = fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true });

/** An owner's `.htaccess` as a publish found it, and as the next would have it. */
const change = fc
  .tuple(linesOf(6), rules, rules)
  .map(([own, before, after]) => {
    const found = withRedirectRules(own, before) ?? "";
    return { found, next: withRedirectRules(found, after) ?? "" };
  })
  .filter(({ found, next }) => found !== next);

describe("mendFrom: a part-written .htaccess, told from a whole one (#3249)", () => {
  it("puts back every file cut as it's written in place", () => {
    fc.assert(
      fc.property(change, at, ({ next }, cut) => {
        const copy = bytes(next);
        const written = copy.subarray(0, Math.floor(cut * copy.byteLength));
        expect(mendFrom(written, copy)).toBe("owners");
      }),
    );
  });

  it("keeps the file when it's the copy that was cut, or nothing was", () => {
    fc.assert(
      fc.property(change, at, ({ found, next }, cut) => {
        const copy = bytes(next);
        expect(mendFrom(bytes(found), copy.subarray(0, Math.floor(cut * copy.byteLength)))).toBe(
          "keep",
        );
        expect(mendFrom(copy, copy)).toBe("keep");
      }),
    );
  });

  it("puts nothing back from a copy with only Webforge's lines, or part of them", () => {
    const copy = bytes(withRedirectRules(undefined, "Redirect 301 /é /b") ?? "");
    for (let end = 0; end <= copy.byteLength; end += 1) {
      for (const current of [undefined, new Uint8Array()]) {
        expect(mendFrom(current, copy.subarray(0, end))).toBe("keep");
      }
    }
    // Part of them in the file would be taken for the owner's, and stay: made whole, unsaid.
    expect(mendFrom(copy.subarray(0, 20), copy)).toBe("ours");
  });
});
