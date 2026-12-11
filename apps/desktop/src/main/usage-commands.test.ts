import { describe, expect, it } from "vitest";
import { USAGE_COMMANDS, usageCommandOf } from "../shared/usage.js";

// The usage summary counts each command by a name from a fixed list (5.40, BD-1): a command the
// list doesn't have isn't counted. Every command's id is in COMMAND_IDS (#2002), and the summary
// counts all of them but its UNCOUNTED few, so what it counts is pinned here: a new command, or
// one moved to UNCOUNTED, changes the list only on purpose.

/** What the summary counts, sorted: as it was when BD-1's list was last decided. */
const COUNTED = [
  "add.item",
  "app.aiApps",
  "app.settings",
  "edit.applyLookOnPage",
  "edit.applyLookOnSite",
  "edit.clearText",
  "edit.copy",
  "edit.copyStyle",
  "edit.cut",
  "edit.delete",
  "edit.deleteSharedSection",
  "edit.detachSharedSection",
  "edit.duplicate",
  "edit.editText",
  "edit.findReplace",
  "edit.moveDown",
  "edit.moveUp",
  "edit.note",
  "edit.paste",
  "edit.pasteLinked",
  "edit.pasteStyle",
  "edit.redo",
  "edit.rename",
  "edit.renameSharedSection",
  "edit.resolveNote",
  "edit.saveSharedSection",
  "edit.selectChild",
  "edit.selectNext",
  "edit.selectNextSibling",
  "edit.selectParent",
  "edit.selectPrevious",
  "edit.selectPreviousSibling",
  "edit.selectSimilar",
  "edit.styleThis",
  "edit.toggleHidden",
  "edit.undo",
  "help.about",
  "help.assistantExamples",
  "help.diagnostics",
  "help.forElement",
  "help.licences",
  "help.open",
  "help.page",
  "help.reportProblem",
  "help.shortcuts",
  "help.tour",
  "help.tryExample",
  "page.goto",
  "page.settings",
  "site.check",
  "site.clearRecent",
  "site.close",
  "site.customCode",
  "site.export",
  "site.new",
  "site.noRecent",
  "site.open",
  "site.openRecent",
  "site.openZip",
  "site.preview",
  "site.previewOnPhone",
  "site.publish",
  "site.quickStart",
  "site.saveKeptCopy",
  "site.savePageImage",
  "site.savePagePdf",
  "site.saveVersion",
  "site.saveZip",
  "site.settings",
  "site.showPhonePreview",
  "site.stopPhonePreview",
  "site.stylesheet",
  "site.versionHistory",
  "theme.show",
  "theme.studio",
  "view.commandBox",
  "view.desktop",
  "view.editorLevel",
  "view.editorMode",
  "view.elementNames",
  "view.interfaceZoomIn",
  "view.interfaceZoomOut",
  "view.interfaceZoomReset",
  "view.mobile",
  "view.nextRegion",
  "view.previousRegion",
  "view.resetPanels",
  "view.showOutlines",
  "view.tablet",
  "view.theme",
  "view.toggleDrawer",
  "view.toggleLeftPanels",
  "view.toggleRightPanels",
  "view.undoHistory",
  "view.zoomActual",
  "view.zoomFit",
  "view.zoomIn",
  "view.zoomOut",
];

describe("the commands the usage summary counts (5.40)", () => {
  it("are listed once each", () => {
    expect(new Set(USAGE_COMMANDS).size).toBe(USAGE_COMMANDS.length);
  });

  it("are the list BD-1 decided, no more and no fewer", () => {
    expect(
      USAGE_COMMANDS.toSorted(),
      "What the usage summary counts is a product decision (BD-1): counting a command, or no " +
        "longer counting one, needs the product owner's yes. Otherwise put a new command's id in " +
        "UNCOUNTED (shared/usage.ts), saying why.",
    ).toEqual(COUNTED);
  });

  it("count an id made from something else by its family's name only", () => {
    expect(usageCommandOf("page.goto.home000000000000")).toBe("page.goto");
    expect(usageCommandOf("add.item.Hero")).toBe("add.item");
    expect(usageCommandOf("help.page.getting-started")).toBe("help.page");
    expect(usageCommandOf("site.openRecent")).toBe("site.openRecent");
    expect(usageCommandOf("edit.undo")).toBe("edit.undo");
    expect(usageCommandOf("help.openCrashReports")).toBeUndefined();
    expect(usageCommandOf("rosas.bakery")).toBeUndefined();
  });
});
