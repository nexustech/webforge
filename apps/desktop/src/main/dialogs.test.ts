import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { t } from "@webforge/i18n";
import { DOCUMENT_EXTENSIONS } from "@webforge/model";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import type { BaseWindow, MessageBoxOptions, OpenDialogOptions, SaveDialogOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNativeDialogs, type DialogParts, type NativeDialogs } from "./dialogs.js";
import { sessionForTest } from "./project-session.test-helper.js";

const parent = { id: 1 } as unknown as BaseWindow;

/** Dialogs answered as `answers` says, recording how they were asked. */
function setUp(
  answers: {
    readonly save?: { canceled: boolean; filePath: string };
    readonly open?: { canceled: boolean; filePaths: string[] };
    readonly test?: { path: string | undefined };
    readonly focusedWindow?: () => BaseWindow | null;
    /** What the save dialog gives back each time it's shown, in order: a path, or a cancel. */
    readonly saves?: readonly (string | undefined)[];
    /** The button chosen each time our own box asks, in order. */
    readonly boxes?: readonly number[];
  } = {},
) {
  const saves = [...(answers.saves ?? [])];
  const boxes = [...(answers.boxes ?? [])];
  const dialog = {
    showSaveDialog: vi.fn(async (_parent: unknown, _options?: SaveDialogOptions) => {
      if (answers.saves === undefined) {
        return answers.save ?? { canceled: false, filePath: "/sites/A.wforge" };
      }
      if (saves.length === 0) throw new Error("The save dialog was shown once too often");
      const filePath = saves.shift();
      return { canceled: filePath === undefined, filePath: filePath ?? "" };
    }),
    showMessageBox: vi.fn(async (_parent: unknown, _options?: MessageBoxOptions) => {
      const response = boxes.shift();
      if (response === undefined) throw new Error("The box was shown once too often");
      return { response, checkboxChecked: false };
    }),
    showOpenDialog: vi.fn(
      async (_parent: unknown, _options?: OpenDialogOptions) =>
        answers.open ?? { canceled: false, filePaths: ["/a", "/b"] },
    ),
  };
  const parts: DialogParts = {
    dialog: dialog as unknown as DialogParts["dialog"],
    focusedWindow: answers.focusedWindow ?? (() => parent),
    testAnswer: async () => answers.test,
  };
  return { dialogs: createNativeDialogs(parts), dialog };
}

const SEVERAL = ["openFile", "multiSelections"];

describe("createNativeDialogs", () => {
  it("asks where to save a new site, named after it, modal to the focused window", async () => {
    const { dialogs, dialog } = setUp();

    await expect(dialogs.project.chooseNewProjectPath("Rosie's Bakery")).resolves.toBe(
      "/sites/A.wforge",
    );
    await dialogs.project.chooseNewProjectPath("");
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(parent, {
      title: t("site.newDialogTitle"),
      defaultPath: "Rosie's Bakery.wforge",
      filters: [{ name: t("site.fileType"), extensions: ["wforge"] }],
    });
    // A site without a name is offered the untitled one.
    expect(dialog.showSaveDialog.mock.calls[1]?.[1]?.defaultPath).toBe(
      `${t("site.untitledName")}.wforge`,
    );
  });

  it("answers nothing for a cancelled or nameless save, and opens without a parent when none is focused", async () => {
    await expect(
      setUp({ save: { canceled: true, filePath: "/x" } }).dialogs.project.chooseNewProjectPath(""),
    ).resolves.toBeUndefined();
    await expect(
      setUp({ save: { canceled: false, filePath: "" } }).dialogs.project.chooseNewProjectPath(""),
    ).resolves.toBeUndefined();

    const { dialogs, dialog } = setUp({ focusedWindow: () => null });
    await dialogs.project.chooseProjectToOpen();
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({ properties: ["openFile"] }),
    );
  });

  it("opens one site, an export folder, and several Media files", async () => {
    const { dialogs, dialog } = setUp();

    await expect(dialogs.project.chooseProjectToOpen()).resolves.toBe("/a");
    await expect(dialogs.export.chooseExportFolder()).resolves.toBe("/a");
    await expect(
      dialogs.media.chooseMediaFiles({ files: "several", kind: "any" }),
    ).resolves.toEqual(["/a", "/b"]);
    expect(dialog.showOpenDialog.mock.calls.map(([, options]) => options?.properties)).toEqual([
      ["openFile"],
      ["openDirectory", "createDirectory", "promptToCreate"],
      ["openFile", "multiSelections"],
    ]);
    const cancelled = setUp({ open: { canceled: true, filePaths: [] } }).dialogs;
    await expect(cancelled.export.chooseExportFolder()).resolves.toBeUndefined();
    await expect(
      cancelled.media.chooseMediaFiles({ files: "several", kind: "any" }),
    ).resolves.toBeUndefined();
  });

  it("asks for the files Media wants: how many, and of which kind (#2752)", async () => {
    // HEIC too, so Media can say what to do with one (#2964).
    const images = ["jpg", "jpeg", "png", "webp", "heic", "heif", "hif"];
    const documents = Object.values(DOCUMENT_EXTENSIONS);
    for (const [wanted, title, properties, extensions] of [
      [
        { files: "several", kind: "any" },
        "Add Images or Files",
        SEVERAL,
        [...images, ...documents],
      ],
      [{ files: "several", kind: "image" }, "Add Images", SEVERAL, images],
      [{ files: "one", kind: "image" }, "Choose a Replacement", ["openFile"], images],
      [{ files: "one", kind: "file" }, "Choose a Replacement", ["openFile"], documents],
    ] as const) {
      const { dialogs, dialog } = setUp();
      await dialogs.media.chooseMediaFiles(wanted);
      expect(dialog.showOpenDialog.mock.calls[0]?.at(-1)).toMatchObject({
        title,
        properties,
        filters: [{ extensions }],
      });
    }
  });

  it("asks for one file of a component's code (C7, #2165)", async () => {
    const { dialogs, dialog } = setUp();
    await expect(dialogs.components.chooseComponentFile()).resolves.toBe("/a");
    expect(dialog.showOpenDialog.mock.calls[0]?.at(-1)).toMatchObject({
      title: "Add from a File",
      properties: ["openFile"],
      filters: [{ extensions: ["tsx", "txt"] }],
    });
    const cancelled = setUp({ open: { canceled: true, filePaths: [] } }).dialogs;
    await expect(cancelled.components.chooseComponentFile()).resolves.toBeUndefined();
  });

  it("saves an export's ZIP under the site's name, as a .zip (3.3)", async () => {
    const { dialogs, dialog } = setUp({ save: { canceled: false, filePath: "/sites/Bakery.zip" } });

    await expect(dialogs.export.chooseExportZip("Rosa's Bakery")).resolves.toBe(
      "/sites/Bakery.zip",
    );
    expect(dialog.showSaveDialog.mock.calls[0]?.at(-1)).toMatchObject({
      defaultPath: "Rosa's Bakery.zip",
      filters: [{ extensions: ["zip"] }],
    });
    await expect(
      setUp({ save: { canceled: true, filePath: "" } }).dialogs.export.chooseExportZip("Bakery"),
    ).resolves.toBeUndefined();
  });

  it("saves a page as a picture or a PDF under its title (5.22)", async () => {
    const { dialogs, dialog } = setUp({
      saves: ["/Desktop/About.png", "/Desktop/Page.pdf"],
    });

    await expect(dialogs.preview.choosePageFileToSave("About us", "png")).resolves.toBe(
      "/Desktop/About.png",
    );
    await dialogs.preview.choosePageFileToSave("", "pdf");
    expect(dialog.showSaveDialog.mock.calls[0]?.at(-1)).toMatchObject({
      title: "Save Page as Image",
      defaultPath: "About us.png",
      filters: [{ name: "PNG image", extensions: ["png"] }],
    });
    expect(dialog.showSaveDialog.mock.calls[1]?.at(-1)).toMatchObject({
      title: "Save Page as PDF",
      defaultPath: "Page.pdf",
      filters: [{ name: "PDF file", extensions: ["pdf"] }],
    });
  });

  it("saves a copy of a site as a ZIP under its name, and opens one ZIP (4.7)", async () => {
    const { dialogs, dialog } = setUp({
      save: { canceled: false, filePath: "/backups/Bakery.zip" },
    });

    await expect(dialogs.project.chooseSiteZipToSave("Rosa's Bakery")).resolves.toBe(
      "/backups/Bakery.zip",
    );
    expect(dialog.showSaveDialog.mock.calls[0]?.at(-1)).toMatchObject({
      title: "Save a Copy of Your Site as a ZIP File",
      defaultPath: "Rosa's Bakery.zip",
      filters: [{ extensions: ["zip"] }],
    });
    await expect(dialogs.project.chooseSiteZipToOpen()).resolves.toBe("/a");
    expect(dialog.showOpenDialog.mock.calls[0]?.at(-1)).toMatchObject({
      title: "Open a Site from a ZIP File",
      filters: [{ extensions: ["zip"] }],
      properties: ["openFile"],
    });
    const cancelled = setUp({
      save: { canceled: true, filePath: "" },
      open: { canceled: true, filePaths: [] },
    }).dialogs;
    await expect(cancelled.project.chooseSiteZipToSave("Bakery")).resolves.toBeUndefined();
    await expect(cancelled.project.chooseSiteZipToOpen()).resolves.toBeUndefined();
  });

  it("takes a test's answer instead of opening a site or export dialog (e2e builds)", async () => {
    const { dialogs, dialog } = setUp({ test: { path: "/test/Site.wforge" } });

    await expect(dialogs.project.chooseNewProjectPath("")).resolves.toBe("/test/Site.wforge");
    await expect(dialogs.project.chooseProjectToOpen()).resolves.toBe("/test/Site.wforge");
    await expect(dialogs.export.chooseExportFolder()).resolves.toBe("/test/Site.wforge");
    // Its ending is added as a person's is, and nothing is asked: no test there can answer.
    await expect(dialogs.export.chooseExportZip("Bakery")).resolves.toBe("/test/Site.wforge.zip");
    await expect(dialogs.project.chooseSiteZipToSave("Bakery")).resolves.toBe(
      "/test/Site.wforge.zip",
    );
    await expect(dialogs.project.chooseSiteZipToOpen()).resolves.toBe("/test/Site.wforge");
    expect(dialog.showSaveDialog).not.toHaveBeenCalled();
    expect(dialog.showOpenDialog).not.toHaveBeenCalled();
    await expect(
      setUp({ test: { path: undefined } }).dialogs.project.chooseNewProjectPath(""),
    ).resolves.toBeUndefined();
  });
});

const ANOTHER_NAME = 0;
const REPLACE = 1;

/** Everything that asks where to save a file, and the ending it gives it. */
const SAVERS: readonly (readonly [
  string,
  string,
  (dialogs: NativeDialogs) => Promise<string | undefined>,
])[] = [
  ["a new site", ".wforge", ({ project }) => project.chooseNewProjectPath("A")],
  ["a site's ZIP", ".zip", ({ project }) => project.chooseSiteZipToSave("A")],
  ["the copy from before", ".wforge", ({ project }) => project.chooseKeptCopyToSave("A")],
  ["an export's ZIP", ".zip", (dialogs) => dialogs.export.chooseExportZip("A")],
  ["diagnostics' report", ".json", ({ diagnostics }) => diagnostics.chooseReportToSave()],
  ["a page's picture", ".png", ({ preview }) => preview.choosePageFileToSave("A", "png")],
  ["a page's PDF", ".pdf", ({ preview }) => preview.choosePageFileToSave("A", "pdf")],
  ["a problem's screenshot", ".png", ({ report }) => report.chooseScreenshotToSave()],
];

describe.each(SAVERS)("a name typed without its ending (#3208): %s", (_, ending, choose) => {
  const tempDir = tempDirFactory("webforge-dialogs-");
  let typed: string;
  let whole: string;

  beforeEach(() => {
    typed = join(tempDir(), "bakery.com");
    whole = `${typed}${ending}`;
  });

  it("adds the ending, with nothing to ask, where no file has the whole name", async () => {
    // One with the name as typed is another file, which stays.
    writeFileSync(typed, "theirs");
    const { dialogs, dialog } = setUp({ saves: [typed] });

    await expect(choose(dialogs)).resolves.toBe(whole);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it("asks before replacing the file that has the whole name, and Replace agrees", async () => {
    writeFileSync(whole, "theirs");
    const { dialogs, dialog } = setUp({ saves: [typed], boxes: [REPLACE] });

    await expect(choose(dialogs)).resolves.toBe(whole);
    expect(dialog.showMessageBox.mock.calls).toEqual([
      [
        parent,
        {
          type: "warning",
          message: `There's already a file called “bakery.com${ending}” in this folder`,
          detail: `Webforge adds “${ending}” to the name you typed. If you replace the file, you can't get it back.`,
          buttons: ["Choose Another Name…", "Replace"],
          defaultId: ANOTHER_NAME,
          cancelId: ANOTHER_NAME,
          noLink: true,
        },
      ],
    ]);
  });

  it("shows the whole name to change on Choose Another Name…, and Cancel there chooses nothing", async () => {
    writeFileSync(whole, "theirs");
    const { dialogs, dialog } = setUp({ saves: [typed, undefined], boxes: [ANOTHER_NAME] });

    await expect(choose(dialogs)).resolves.toBeUndefined();
    const [first, second] = dialog.showSaveDialog.mock.calls.map(([, options]) => options);
    expect(second).toEqual({ ...first, defaultPath: whole });
    expect(readFileSync(whole, "utf8")).toBe("theirs");
  });

  it("asks again about a second name without its ending", async () => {
    writeFileSync(whole, "theirs");
    const { dialogs, dialog } = setUp({
      saves: [typed, typed, whole],
      boxes: [ANOTHER_NAME, ANOTHER_NAME],
    });

    // The third time, the whole name: the system has asked about that one.
    await expect(choose(dialogs)).resolves.toBe(whole);
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(2);
  });

  it("leaves the system's own question alone where the ending was typed, in any case", async () => {
    const upper = `${typed}${ending.toUpperCase()}`;
    writeFileSync(upper, "theirs");
    const { dialogs, dialog } = setUp({ saves: [upper] });

    await expect(choose(dialogs)).resolves.toBe(upper);
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });
});

describe("the question about a file with the whole name (#3208)", () => {
  const tempDir = tempDirFactory("webforge-dialogs-");

  it("is over the window the save dialog was over, though none has the focus by then", async () => {
    const path = join(tempDir(), "Bakery");
    writeFileSync(`${path}.wforge`, "theirs");
    for (const window of [parent, null]) {
      const focusedWindow = vi.fn<() => BaseWindow | null>(() => null);
      focusedWindow.mockReturnValueOnce(window);
      const { dialogs, dialog } = setUp({ saves: [path], boxes: [REPLACE], focusedWindow });

      await dialogs.project.chooseNewProjectPath("");

      expect(dialog.showMessageBox.mock.calls[0]).toHaveLength(window === null ? 1 : 2);
      if (window !== null) expect(dialog.showMessageBox.mock.calls[0]?.[0]).toBe(parent);
    }
  });

  it("is asked too when the path can't be looked at, as a file may be there", async () => {
    // No system can look at a path with a null character: an existence check would say "no file".
    const path = join(tempDir(), "bakery\0.com");
    const { dialogs, dialog } = setUp({ saves: [path], boxes: [REPLACE] });

    await expect(dialogs.project.chooseNewProjectPath("")).resolves.toBe(`${path}.wforge`);
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
  });

  it("leaves the first site's file as it was when it's to be replaced and the new one can't be built", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const path = join(tempDir(), "bakery.com");
    writeFileSync(`${path}.wforge`, "the first site");
    const { dialogs } = setUp({ saves: [path], boxes: [REPLACE] });
    const session = sessionForTest();

    const chosen = await dialogs.project.chooseNewProjectPath("");
    const result = await session.create(chosen ?? "", {
      build: async () => {
        throw new Error("SQLITE_FULL");
      },
      beforeOpen: async () => "go",
    });

    expect(result).toEqual({ status: "failed", reason: "not-made" });
    expect(readFileSync(`${path}.wforge`, "utf8")).toBe("the first site");
  });
});
