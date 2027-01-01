// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RefusedFiles } from "../../shared/refused-files.js";
import { createPublishOutcomes, PublishOutcomeDialogs } from "./PublishOutcomeDialogs.js";

afterEach(cleanup);

const ABOUT = { address: "https://rosas.example/about.html", title: "About" };
const OLD = { address: "https://rosas.example/old.html" };
const MENU = { address: "https://rosas.example/files/menu.pdf" };
const NEXT =
  "Webforge tries again the next time you publish here. If this message comes back, ask your web host why it can't remove files.";

/** *Your site is live*, saying what the host refused to remove; gives its words, a line for each. */
function said(refused: RefusedFiles): string[] {
  const outcomes = createPublishOutcomes();
  outcomes.showLive({
    operationId: "1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f",
    url: "https://rosas.example/",
    check: "live",
    uploaded: 1,
    unchanged: 2,
    removed: 0,
    versionSaved: true,
    refused,
  });
  render(<PublishOutcomeDialogs state={outcomes.state} openLive={vi.fn()} copyLink={vi.fn()} />);
  const lines = [...screen.getByRole("dialog").querySelectorAll("h3, li, p")].map(
    ({ textContent }) => textContent ?? "",
  );
  return lines.slice(
    lines.findIndex((line) => line.includes("refused to remove")),
    lines.findIndex((line) => line.startsWith("Sent:")),
  );
}

describe("what the web host refused to remove, in Your site is live (#3197)", () => {
  it.each<[string, RefusedFiles, string[]]>([
    [
      "one page",
      { pages: 1, documents: 0, others: 0, listed: [ABOUT] },
      [
        "Your web host refused to remove a page, so visitors may still be able to open it:",
        "“About”, at https://rosas.example/about.html",
      ],
    ],
    [
      "pages, one with no name to be found",
      { pages: 2, documents: 0, others: 0, listed: [ABOUT, OLD] },
      [
        "Your web host refused to remove 2 pages, so visitors may still be able to open them:",
        "“About”, at https://rosas.example/about.html",
        "https://rosas.example/old.html",
      ],
    ],
    [
      "one document",
      { pages: 0, documents: 1, others: 0, listed: [MENU] },
      [
        "Your web host refused to remove a file, so visitors may still be able to open it:",
        "https://rosas.example/files/menu.pdf",
      ],
    ],
    [
      "documents, more than are listed",
      { pages: 0, documents: 4, others: 0, listed: [MENU] },
      [
        "Your web host refused to remove 4 files, so visitors may still be able to open them:",
        "https://rosas.example/files/menu.pdf",
        "And 3 more.",
      ],
    ],
    [
      "a page and a document, with another file",
      { pages: 1, documents: 1, others: 1, listed: [ABOUT, MENU] },
      [
        "Your web host refused to remove 2 pages and files, so visitors may still be able to open them:",
        "“About”, at https://rosas.example/about.html",
        "https://rosas.example/files/menu.pdf",
        "Your web host refused to remove another file that isn't in what you just published, such as an image or a style. Anyone who has its address may still be able to open it.",
      ],
    ],
    [
      "a page with other files",
      { pages: 1, documents: 0, others: 12, listed: [ABOUT] },
      [
        "Your web host refused to remove a page, so visitors may still be able to open it:",
        "“About”, at https://rosas.example/about.html",
        "Your web host refused to remove 12 other files that aren't in what you just published, such as images or styles. Anyone who has a file's address may still be able to open it.",
      ],
    ],
    [
      "one file of another kind",
      { pages: 0, documents: 0, others: 1, listed: [] },
      [
        "Your web host refused to remove a file that isn't in what you just published, such as an image or a style. Anyone who has its address may still be able to open it.",
      ],
    ],
    [
      "files of another kind",
      { pages: 0, documents: 0, others: 12, listed: [] },
      [
        "Your web host refused to remove 12 files that aren't in what you just published, such as images or styles. Anyone who has a file's address may still be able to open it.",
      ],
    ],
  ])("says so of %s, and what happens next, once", (_, refused, lines) => {
    expect(said(refused)).toEqual([...lines, NEXT]);
  });
});
