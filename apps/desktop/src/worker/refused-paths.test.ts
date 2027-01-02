import { describe, expect, it } from "vitest";
import { MAX_REFUSED_LISTED, refusedPathsSchema } from "../shared/refused-files.js";
import { refusedPaths } from "./refused-paths.js";

describe("refusedPaths (#3197)", () => {
  it("lists the pages, then the documents, and counts the rest", () => {
    expect(
      refusedPaths([
        "services/plumbing.html",
        "about.html",
        // A page's copy for AI, a page's picture and its style: nobody chose their names.
        "about.md",
        "assets/images/shop-640.webp",
        "assets/css/site.css",
        "files/price-list.pdf",
        // A page in a folder the person called "files".
        "files/forms.html",
      ]),
    ).toEqual({
      pages: 3,
      documents: 1,
      others: 3,
      paths: ["about.html", "files/forms.html", "services/plumbing.html", "files/price-list.pdf"],
    });
  });

  it("lists no more than the window takes, and counts them all", () => {
    const many = Array.from({ length: 30 }, (_, at) => `page-${at + 10}.html`);
    const told = refusedPaths([...many, "files/menu.pdf"]);
    expect(told).toMatchObject({ pages: 30, documents: 1, others: 0 });
    expect(told.paths).toEqual(many.slice(0, MAX_REFUSED_LISTED));
    expect(refusedPathsSchema.safeParse(told).success).toBe(true);
  });
});
