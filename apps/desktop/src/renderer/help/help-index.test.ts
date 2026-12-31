import { describe, expect, it } from "vitest";
import { bundledHelpIndex } from "./help-index.js";
import { bundledHelpLibrary } from "./help-library.js";
import HELP_LINKS from "./help-links.json";

describe("bundledHelpIndex (#3004)", () => {
  it("has every page as the Help window's library does, in its order", () => {
    const told = ({ id, title, summary }: { id: string; title: string; summary: string }) => ({
      id,
      title,
      summary,
    });
    expect(bundledHelpIndex().ordered.map(told)).toEqual(bundledHelpLibrary().ordered.map(told));
  });

  it("names every heading a ? opens, with the app's name filled in", () => {
    for (const link of Object.values(HELP_LINKS)) {
      if (!("anchor" in link)) continue;
      const page = bundledHelpIndex().pages.get(link.page);
      const heading = page?.headings.find(({ anchor }) => anchor === link.anchor);
      expect(heading?.text, `${link.page}#${link.anchor}`).toBeTruthy();
    }
    expect(JSON.stringify(bundledHelpIndex().ordered)).not.toContain("{appName}");
  });
});
