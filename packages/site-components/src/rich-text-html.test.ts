import { describe, expect, it, vi } from "vitest";
import { rememberedByText, sanitizeRichText, sanitizeStoredRichText } from "./rich-text-html.js";

const HOSTILE =
  '<p onclick="x()">Hi<script>alert(1)</script> <a href="javascript:alert(1)">a</a></p><style>p{}</style>';

describe("sanitizeStoredRichText (4.8)", () => {
  it("cleans rich text as the export does", () => {
    expect(sanitizeStoredRichText(HOSTILE)).toBe("<p>Hi <a>a</a></p>");
    expect(sanitizeStoredRichText(HOSTILE)).toBe(sanitizeRichText(HOSTILE));
  });

  it("keeps links to the site's pages and documents, which the export drops until it rewrites them", () => {
    const html =
      '<p><a href="webforge:page/page-about#team">Team</a> <a href="webforge:file/abc?download" target="_blank">List</a></p>';
    expect(sanitizeStoredRichText(html)).toBe(
      '<p><a href="webforge:page/page-about#team">Team</a> <a href="webforge:file/abc?download" target="_blank" rel="noopener">List</a></p>',
    );
    expect(sanitizeRichText(html)).not.toContain("webforge:");
  });
});

describe("rememberedByText (#2942)", () => {
  /** A hundred texts as long as one may be, each its own. */
  const longest = (letter: string) =>
    Array.from({ length: 100 }, (_, n) => `${n}`.padEnd(20_000, letter));

  it("makes each text's once, for the longest list there is, one with nothing in it too", () => {
    const make = vi.fn((text: string) => (text === "" ? undefined : text.toUpperCase()));
    const remembered = rememberedByText(make);
    for (let again = 0; again < 3; again += 1) {
      for (const text of longest("a")) expect(remembered(text)).toBe(text.toUpperCase());
      expect(remembered("")).toBeUndefined();
    }
    expect(make).toHaveBeenCalledTimes(101);
  });

  it("keeps as much as it's told, counting a text that's left as it was once", () => {
    const same = vi.fn((text: string) => text);
    const changed = vi.fn((text: string) => text.toUpperCase());
    for (const make of [same, changed]) {
      const remembered = rememberedByText(make, 10);
      remembered("sixsix");
      remembered("sixsix");
    }
    expect(same).toHaveBeenCalledTimes(1);
    // Before and after are 12 characters.
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("keeps no more than that, so a long session's texts don't fill the memory", () => {
    const make = vi.fn((text: string) => text);
    const remembered = rememberedByText(make);
    const [first = ""] = longest("a");
    for (const letter of ["a", "b", "c"]) for (const text of longest(letter)) remembered(text);
    make.mockClear();
    remembered(first);
    expect(make).toHaveBeenCalledOnce();
  });
});

describe("text marks in rich text (2.25, ST-3)", () => {
  it("keeps underline and the theme's highlight and colour classes, and nothing else on a span", () => {
    const html =
      '<p><u>Read</u> <span class="bg-secondary/30">this</span> <span class="text-primary">now</span></p>';
    expect(sanitizeRichText(html)).toBe(html);
    expect(sanitizeStoredRichText(html)).toBe(html);
    expect(
      sanitizeRichText(
        '<p><span class="text-primary evil" style="color:red" onclick="x()">Hi</span> <span class="font-black">there</span></p>',
      ),
    ).toBe('<p><span class="text-primary">Hi</span> <span>there</span></p>');
  });
});
