// @vitest-environment happy-dom

import { render } from "@testing-library/react";
import { reason } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import {
  DisabledReason,
  LabelWithReason,
  menuItemOff,
  plainMenuItemOff,
  reasonRow,
  reasonsShown,
  tipWithReason,
} from "./disabled-reason.js";

const PASTE = reason("edit.pasteStyle.nothingCopied");
const PASTE_GROUP = reason("editPanel.group.paste.nothing");

describe("DisabledReason (UR-11, #1773)", () => {
  it("draws the reason after the info mark, which screen readers don't hear", () => {
    const { container } = render(<DisabledReason>{PASTE}</DisabledReason>);
    const line = container.querySelector("[data-slot=disabled-reason]");
    expect(line?.textContent).toBe(PASTE);
    expect(line?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    // Its own colour and size: brighter than the dimmed name, at 12 px.
    expect(line?.className).toContain("text-muted-foreground");
    expect(line?.className).toContain("text-2xs");
    // Its mark 12 px wherever it is: a menu row's `[&_svg]:size-4` mustn't win.
    expect(line?.querySelector("svg")?.getAttribute("class")).toContain("size-3!");
  });
});

describe("LabelWithReason", () => {
  it("is the name alone while there's no reason", () => {
    const { container } = render(<LabelWithReason name="Paste Style" reason={undefined} />);
    expect(container.textContent).toBe("Paste Style");
    expect(container.querySelector("[data-slot=disabled-reason]")).toBeNull();
  });

  it("puts the reason under the name, hidden from screen readers, as the row describes itself", () => {
    const { container } = render(<LabelWithReason name="Paste Style" reason={PASTE} />);
    const line = container.querySelector("[data-slot=disabled-reason]");
    expect(line?.getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toBe(`Paste Style${PASTE}`);
  });
});

describe("tipWithReason", () => {
  it("is the tip alone while there's no reason", () => {
    expect(tipWithReason("Paste group", undefined)).toBe("Paste group");
  });

  it("is the reason in the shared line where there's no tip", () => {
    const { container } = render(tipWithReason(undefined, PASTE_GROUP));
    expect(container.querySelector("[data-slot=disabled-reason]")?.textContent).toBe(PASTE_GROUP);
  });

  it("puts the tip, then the reason, read as one description with a space between", () => {
    const { container } = render(tipWithReason("Paste group", PASTE_GROUP));
    expect(container.textContent).toBe(`Paste group ${PASTE_GROUP}`);
    // Heard in full: the reason isn't hidden in a tooltip, which is a description already.
    expect(
      container.querySelector("[data-slot=disabled-reason]")?.getAttribute("aria-hidden"),
    ).toBeNull();
  });
});

describe("reasonRow", () => {
  it("gives a row nothing while there's no reason", () => {
    expect(reasonRow(undefined)).toEqual({});
  });

  it("makes a row two lines tall and describes it by its reason", () => {
    expect(reasonRow(PASTE)).toEqual({
      className: "h-auto min-h-6 py-0.5",
      "aria-description": PASTE,
    });
  });

  it("describes a row whose run shows the reason elsewhere, one line tall (#2187)", () => {
    expect(reasonRow(PASTE, false)).toEqual({ "aria-description": PASTE });
  });
});

describe("reasonsShown (#2187; product owner, 9 Dec 2026)", () => {
  type Row = { readonly reason?: typeof PASTE; readonly separated?: boolean };
  const shown = (rows: readonly Row[]) =>
    reasonsShown(
      rows,
      (row) => row.reason,
      (row) => row.separated === true,
    );

  it("shows a run's shared reason once, under its last row", () => {
    expect(shown([{ reason: PASTE }, { reason: PASTE }, { reason: PASTE }])).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("ends a run at another reason, an available row or a separator", () => {
    expect(
      shown([
        { reason: PASTE },
        { reason: PASTE_GROUP },
        { reason: PASTE_GROUP },
        {},
        { reason: PASTE_GROUP },
        { reason: PASTE_GROUP, separated: true },
      ]),
    ).toEqual([true, false, true, false, true, true]);
  });
});

describe("menuItemOff (#2251)", () => {
  it("leaves an available item as it is", () => {
    expect(menuItemOff({}, "row")).toEqual({ className: "row" });
    expect(menuItemOff({ unavailable: false }, "row")).toEqual({ className: "row" });
  });

  it("turns an item off with its reason: described by it, its row grown for the reason's line", () => {
    expect(menuItemOff({ unavailable: PASTE }, "row")).toEqual({
      disabled: true,
      "aria-description": PASTE,
      className: `row ${reasonRow(PASTE).className}`,
    });
  });

  it("lets the caller's classes win over the reason's row", () => {
    expect(menuItemOff({ unavailable: PASTE }, "h-6", "h-8").className).toBe("min-h-6 py-0.5 h-8");
  });

  it("keeps the description, not the taller row, where another item of its run shows the reason", () => {
    expect(menuItemOff({ unavailable: PASTE, reasonShown: false }, "row")).toEqual({
      disabled: true,
      "aria-description": PASTE,
      className: "row",
    });
  });
});

describe("plainMenuItemOff (UR-15, #2251)", () => {
  it("leaves a reason shown in a line to menuItemOff", () => {
    expect(plainMenuItemOff({ unavailable: PASTE }, "row")).toEqual(
      menuItemOff({ unavailable: PASTE }, "row"),
    );
    expect(plainMenuItemOff({ reasonAs: "tooltip" }, "row")).toEqual({ className: "row" });
  });

  it("keeps an item whose tooltip says why focusable: aria-disabled, and choosing it does nothing", () => {
    const off = plainMenuItemOff({ unavailable: PASTE, reasonAs: "tooltip" }, "row");
    expect(off).not.toHaveProperty("disabled");
    expect(off["aria-disabled"]).toBe(true);
    const event = new Event("menu.itemSelect", { cancelable: true });
    off.onSelect?.(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
