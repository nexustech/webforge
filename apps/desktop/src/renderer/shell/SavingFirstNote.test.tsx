// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { savingFirstForTest } from "../testing/fixtures.js";
import { SavingFirstNote, SavingFirstShownAbove } from "./SavingFirstNote.js";

afterEach(cleanup);

describe("SavingFirstNote", () => {
  it("says nothing inside a place whose bar already says it, so it isn't said twice (#2011)", () => {
    const saving = savingFirstForTest();
    render(
      <SavingFirstShownAbove siteWide={saving}>
        <SavingFirstNote siteWide={saving} className="flex-row" />
      </SavingFirstShownAbove>,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("still says it there for another saving, and anywhere outside such a place", () => {
    const saving = savingFirstForTest();
    render(
      <>
        <SavingFirstShownAbove siteWide={savingFirstForTest()}>
          <SavingFirstNote siteWide={saving} className="flex-row" />
        </SavingFirstShownAbove>
        <SavingFirstNote siteWide={saving} className="flex-row" />
      </>,
    );
    expect(screen.getAllByRole("status")).toHaveLength(2);
  });
});
