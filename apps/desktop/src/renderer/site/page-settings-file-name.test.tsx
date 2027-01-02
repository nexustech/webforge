// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { EditorLevelProvider } from "@webforge/editor-ui";
import { reason } from "@webforge/i18n";
import type { PageEntry } from "@webforge/model";
import { afterEach, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { PageSettingsDialog } from "./PageSettingsDialog.js";

afterEach(cleanup);

/** What `page`'s File name says under it, and whether that's why it's off, in Advanced mode. */
function fileLine(site: ReturnType<typeof starterSite>, page: PageEntry | undefined) {
  if (page === undefined) throw new Error("no page");
  render(
    <EditorLevelProvider level="advanced">
      <PageSettingsDialog
        open
        site={site}
        page={page}
        onPageGone={vi.fn()}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    </EditorLevelProvider>,
  );
  const input = document.querySelector('[data-field="slug"] input');
  const line = document.getElementById(input?.getAttribute("aria-describedby") ?? "");
  const found = {
    words: line?.textContent,
    marked: line?.querySelector('[data-slot="disabled-reason"]') !== null,
  };
  cleanup();
  return found;
}

it("says why the Home page's and Page not found's File name is off, after the mark (#2272)", () => {
  const site = starterSite();
  const pages = Object.values(site.pages);
  expect(fileLine(site, site.pages[site.homePageId])).toEqual({
    words: reason("pageSettings.homeFile"),
    marked: true,
  });
  expect(
    fileLine(
      site,
      pages.find((each) => each.kind === "not-found"),
    ),
  ).toEqual({ words: reason("pageSettings.notFoundFile"), marked: true });
});
